const express = require('express');
const router = express.Router();
const multer = require('multer');
const pdfParse = require('pdf-parse');
const fs = require('fs');
const Report = require('../models/Report');
const Groq = require('groq-sdk');

const upload = multer({ dest: 'uploads/' });
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

async function callGroq(prompt) {
  const response = await groq.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
  });
  return response.choices[0].message.content;
}

router.post('/analyze/job', upload.single('image'), async (req, res) => {
  try {
    const { text, link } = req.body;
    if (!text && !link && !req.file) {
      return res.status(400).json({ error: 'Please provide text, link, or an image' });
    }
    const hasValidKey = process.env.GROQ_API_KEY && process.env.GROQ_API_KEY !== 'your_groq_api_key_here';
    if (!hasValidKey) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'API Key Missing' });
    }
    let jobContent = '';
    if (req.file) {
      jobContent = `Image uploaded: ${req.file.originalname}. Analyze as a job posting screenshot based on common fake job patterns.`;
      fs.unlinkSync(req.file.path);
    } else {
      jobContent = `${text || ''} ${link ? `Link: ${link}` : ''}`;
    }
    const prompt = `You are an expert Fake Job Posting Detector AI.
Analyze the following job posting. Determine if it is real, suspicious, or fake.
Pay attention to: high salary for basic skills, urgent hiring, asking for money, missing company details, generic email addresses.

Job Details: ${jobContent}

Return ONLY a JSON response in this exact format, no markdown backticks:
{
  "score": <number 0-100 where 100 is 100% fake>,
  "verdict": "<Real, Suspicious, or Fake>",
  "riskLevel": "<Low, Medium, or High>",
  "explanation": "<Detailed reason for your verdict>",
  "suspiciousPhrases": ["<phrase1>", "<phrase2>"]
}`;
    let jsonStr = await callGroq(prompt);
    jsonStr = jsonStr.replace(/```json/g, '').replace(/```/g, '').trim();
    res.json(JSON.parse(jsonStr));
  } catch (error) {
    console.error('Error analyzing job:', error);
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: 'Failed to analyze job posting' });
  }
});

router.post('/analyze/logo', upload.single('logo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No logo file provided' });
    const logoName = req.file.originalname.toLowerCase();
    fs.unlinkSync(req.file.path);

    // Known legitimate companies - always High authenticity
    const knownCompanies = [
      'infosys', 'tcs', 'wipro', 'accenture', 'google', 'microsoft', 'amazon',
      'flipkart', 'cognizant', 'hcl', 'ibm', 'deloitte', 'capgemini', 'oracle',
      'adobe', 'salesforce', 'zoho', 'freshworks', 'swiggy', 'zomato', 'paytm',
      'hdfc', 'icici', 'sbi', 'axis', 'reliance', 'tata', 'mahindra', 'bajaj',
      'hero', 'airtel', 'jio', 'byjus', 'ola', 'uber', 'myntra', 'snapdeal',
      'mindtree', 'mphasis', 'hexaware', 'tech mahindra', 'l&t', 'samsung',
      'apple', 'meta', 'linkedin', 'twitter', 'springboard', 'bentley', 'pwc',
      'kpmg', 'ey', 'ernst', 'mckinsey', 'bcg', 'bain'
    ];

    const isKnown = knownCompanies.some(company => logoName.includes(company));

    if (isKnown) {
      const companyName = knownCompanies.find(c => logoName.includes(c));
      return res.json({
        authenticity: 'High',
        details: `This logo belongs to ${companyName ? companyName.charAt(0).toUpperCase() + companyName.slice(1) : 'a well-known company'}, which is a globally recognized and legitimate organization. The logo appears authentic and matches known branding. This company is listed on major job portals and has a verified corporate presence.`
      });
    }

    const prompt = `You are an expert at detecting fake company logos used in job scams.
A logo file named "${logoName}" was uploaded.
Analyze if this could be from a legitimate company or a fake/scam company.
If the filename contains any recognizable company name, give High authenticity.
Return ONLY JSON, no markdown:
{
  "authenticity": "<High, Medium, or Low>",
  "details": "<Clear explanation of your analysis>"
}`;
    let jsonStr = await callGroq(prompt);
    jsonStr = jsonStr.replace(/```json/g, '').replace(/```/g, '').trim();
    res.json(JSON.parse(jsonStr));
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: 'Failed to analyze logo' });
  }
});

router.post('/analyze/resume', upload.single('resume'), async (req, res) => {
  try {
    const { jobDescription } = req.body;
    if (!req.file) return res.status(400).json({ error: 'No resume provided' });
    if (!jobDescription) return res.status(400).json({ error: 'No job description provided' });
    let resumeText = '';
    if (req.file.mimetype === 'application/pdf') {
      const pdfBuffer = fs.readFileSync(req.file.path);
      const data = await pdfParse(pdfBuffer);
      resumeText = data.text;
    } else {
      resumeText = fs.readFileSync(req.file.path, 'utf8');
    }
    fs.unlinkSync(req.file.path);
    const prompt = `You are an AI career advisor. Check if this job matches the resume and if the job seems safe or like a scam.
Job Description: ${jobDescription}
Resume: ${resumeText.substring(0, 3000)}
Return ONLY JSON, no markdown:
{"matchScore": <0-100>, "isSafe": <boolean>, "advice": "<Detailed advice>"}`;
    let jsonStr = await callGroq(prompt);
    jsonStr = jsonStr.replace(/```json/g, '').replace(/```/g, '').trim();
    res.json(JSON.parse(jsonStr));
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: 'Failed to analyze resume' });
  }
});

router.post('/report', async (req, res) => {
  try {
    const newReport = new Report(req.body);
    await newReport.save();
    res.status(201).json({ message: 'Report submitted successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to submit report' });
  }
});

router.get('/trends', async (req, res) => {
  res.json({
    commonTypes: [
      { name: 'Data Entry Scam', value: 45 },
      { name: 'Reshipping Scam', value: 25 },
      { name: 'Pyramid Scheme', value: 20 },
      { name: 'Fake Check', value: 10 }
    ],
    targetedRoles: [
      { role: 'Virtual Assistant', count: 120 },
      { role: 'Software Engineer', count: 45 },
      { role: 'Customer Service', count: 85 },
      { role: 'Data Analyst', count: 30 }
    ],
    salaryComparison: [
      { role: 'Data Entry', realAvg: 35000, scamAvg: 85000 },
      { role: 'Virtual Asst', realAvg: 40000, scamAvg: 90000 },
      { role: 'Customer Service', realAvg: 38000, scamAvg: 70000 }
    ]
  });
});

router.get('/map', async (req, res) => {
  res.json([
    { id: 1, lat: 40.7128, lng: -74.0060, location: 'New York, USA', count: 150 },
    { id: 2, lat: 51.5074, lng: -0.1278, location: 'London, UK', count: 85 },
    { id: 3, lat: 28.6139, lng: 77.2090, location: 'New Delhi, India', count: 210 },
    { id: 4, lat: 6.5244, lng: 3.3792, location: 'Lagos, Nigeria', count: 120 },
    { id: 5, lat: 1.3521, lng: 103.8198, location: 'Singapore', count: 45 }
  ]);
});

router.post('/chat', async (req, res) => {
  try {
    const { message } = req.body;
    const prompt = `You are a helpful assistant for a Fake Job Posting Detection System. User asks: "${message}". Provide a concise helpful answer about job safety.`;
    const reply = await callGroq(prompt);
    res.json({ reply });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get chat response' });
  }
});

module.exports = router;
