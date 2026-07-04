const express = require("express");
const cors = require("cors");
const multer = require("multer");
const dotenv = require("dotenv");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const crypto = require("crypto");
const axios = require("axios");
const FormData = require("form-data");
const rateLimit = require("express-rate-limit");

dotenv.config();

const app = express();
app.use(cors({ 
  origin: [
    "http://localhost:5173",
    "https://crop-insurance-dapp.vercel.app",
    "https://crop-insurance-dapp-o2kca649y-anaydev29s-projects.vercel.app"
  ]
}));
app.use(express.json());

// ── RATE LIMITING ──
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,                   // max 20 requests per IP per 15 min
  message: { error: "Too many requests, please try again later." },
});
app.use("/analyze", limiter);

// ── FILE VALIDATION ──
const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(new Error("Invalid file type. Only JPG, PNG, WEBP allowed."));
    }
    cb(null, true);
  },
});

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ── IPFS UPLOAD ──
async function uploadToIPFS(reportString, filename) {
  const formData = new FormData();
  const blob = Buffer.from(reportString);
  formData.append("file", blob, { filename, contentType: "application/json" });

  const response = await axios.post(
    "https://api.pinata.cloud/pinning/pinFileToIPFS",
    formData,
    {
      headers: {
        Authorization: `Bearer ${process.env.PINATA_JWT}`,
        ...formData.getHeaders(),
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    }
  );
  return response.data.IpfsHash;
}

// ── ROUTES ──
app.get("/", (req, res) => {
  res.json({ status: "ok", message: "Crop Insurance AI Backend 🌾" });
});

app.post("/analyze", upload.array("images", 3), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: "No images uploaded" });
    }

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const prompt = `You are an agricultural disease detection expert.
You are given ${req.files.length} image(s) of the same crop from different angles.
Analyze all images together and respond with ONLY valid JSON, no markdown, no backticks:
{
  "disease": "disease name or 'Healthy'",
  "severity": "None | Mild | Moderate | Severe",
  "confidence": 0.0,
  "affectedArea": "e.g. '20%'",
  "recommendation": "brief action",
  "compensationEligible": true
}`;

    const imageParts = req.files.map(file => ({
      inlineData: { mimeType: file.mimetype, data: file.buffer.toString("base64") }
    }));

    const result = await model.generateContent([prompt, ...imageParts]);
    let text = result.response.text().replace(/```json|```/g, "").trim();
    const report = JSON.parse(text);

    const required = ["disease", "severity", "confidence", "affectedArea", "recommendation", "compensationEligible"];
    for (const field of required) {
      if (!(field in report)) throw new Error(`Missing field: ${field}`);
    }

    const CONFIDENCE_THRESHOLD = 0.70;
    if (report.confidence < CONFIDENCE_THRESHOLD) {
      return res.status(200).json({
        success: false, rejected: true,
        reason: `AI confidence too low (${(report.confidence * 100).toFixed(0)}%). Please upload clearer images.`,
        confidence: report.confidence,
      });
    }

    const reportString = JSON.stringify(report);
    const reportHash = "0x" + crypto.createHash("sha256").update(reportString).digest("hex");
    const ipfsHash = await uploadToIPFS(reportString, `crop-report-${Date.now()}.json`);

    res.json({ success: true, report, reportHash, ipfsHash, ipfsUrl: `https://gateway.pinata.cloud/ipfs/${ipfsHash}` });

  } catch (error) {
    console.error("Analyze error:", error.message);
    if (error.code === "LIMIT_FILE_SIZE") return res.status(400).json({ error: "File too large. Max 5MB." });
    res.status(500).json({ error: "Analysis failed. Please try again." });
  }
});

// ── MULTER ERROR HANDLER ──
app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "File too large. Max 5MB." });
  }
  if (err.message?.includes("Invalid file type")) {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));