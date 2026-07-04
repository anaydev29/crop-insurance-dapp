const express = require("express");
const cors = require("cors");
const multer = require("multer");
const dotenv = require("dotenv");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const crypto = require("crypto");
const axios = require("axios");
const FormData = require("form-data");
const rateLimit = require("express-rate-limit");
const imghash = require('imghash');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const exifr = require('exifr');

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

// ── PERCEPTUAL HASH STORE ──
const HASHES_FILE = path.join(__dirname, 'seen_hashes.json');

function loadSeenHashes() {
  try {
    if (fs.existsSync(HASHES_FILE)) {
      return JSON.parse(fs.readFileSync(HASHES_FILE, 'utf8'));
    }
  } catch (e) {}
  return [];
}

function saveHash(hash) {
  const hashes = loadSeenHashes();
  hashes.push({ hash, timestamp: Date.now() });
  fs.writeFileSync(HASHES_FILE, JSON.stringify(hashes));
}

function hammingDistance(hash1, hash2) {
  let distance = 0;
  for (let i = 0; i < Math.min(hash1.length, hash2.length); i++) {
    if (hash1[i] !== hash2[i]) distance++;
  }
  return distance;
}

function isDuplicate(newHash) {
  const seenHashes = loadSeenHashes();
  for (const entry of seenHashes) {
    const distance = hammingDistance(newHash, entry.hash);
    if (distance < 10) return true; // images >90% similar are duplicates
  }
  return false;
}

// ── IMAGE AUTHENTICITY CHECK ──
async function validateImageAuthenticity(buffer) {
  const warnings = [];
  try {
    const exif = await exifr.parse(buffer, {
      pick: ['Make', 'Model', 'DateTime', 'GPSLatitude', 'GPSLongitude', 'Software']
    });

    if (!exif) {
      warnings.push("No EXIF metadata found — image may be downloaded or AI-generated.");
    } else {
      const software = exif.Software || '';
      const aiSignatures = ['midjourney', 'stable diffusion', 'dall-e', 'firefly', 'canva ai', 'imagen'];
      const isAIGenerated = aiSignatures.some(sig => software.toLowerCase().includes(sig));

      if (isAIGenerated) {
        return { valid: false, reason: "Image appears to be AI-generated. Real crop photos required." };
      }

      if (!exif.Make && !exif.Model) {
        warnings.push("No camera information found in image metadata.");
      }
    }
  } catch (e) {
    warnings.push("Could not read image metadata.");
  }
  return { valid: true, warnings };
}

// ── RATE LIMITING ──
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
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

    // ── STEP 1: Generate perceptual hash ──
    const pngBuffer = await sharp(req.files[0].buffer).png().toBuffer();
    const tempPath = path.join(__dirname, `temp_${Date.now()}.png`);
    fs.writeFileSync(tempPath, pngBuffer);

    let imageHash;
    try {
      imageHash = await imghash.hash(tempPath);
    } finally {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    }

    // ── STEP 2: Check for duplicate image ──
    if (isDuplicate(imageHash)) {
      return res.status(400).json({
        success: false,
        error: "Duplicate image detected. This crop image has already been used in a previous claim."
      });
    }

    // ── STEP 3: Validate image authenticity (BEFORE saving hash) ──
    const authCheck = await validateImageAuthenticity(req.files[0].buffer);
    if (!authCheck.valid) {
      return res.status(400).json({
        success: false,
        error: authCheck.reason
      });
    }

    // ── STEP 4: Save hash (only after passing all checks) ──
    saveHash(imageHash);

    // ── STEP 5: AI Analysis ──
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

    // ── STEP 6: Validate report fields ──
    const required = ["disease", "severity", "confidence", "affectedArea", "recommendation", "compensationEligible"];
    for (const field of required) {
      if (!(field in report)) throw new Error(`Missing field: ${field}`);
    }

    // ── STEP 7: Confidence threshold check ──
    const CONFIDENCE_THRESHOLD = 0.70;
    if (report.confidence < CONFIDENCE_THRESHOLD) {
      return res.status(200).json({
        success: false,
        rejected: true,
        reason: `AI confidence too low (${(report.confidence * 100).toFixed(0)}%). Please upload clearer images.`,
        confidence: report.confidence,
      });
    }

    // ── STEP 8: Upload report to IPFS ──
    const reportString = JSON.stringify(report);
    const reportHash = "0x" + crypto.createHash("sha256").update(reportString).digest("hex");
    const ipfsHash = await uploadToIPFS(reportString, `crop-report-${Date.now()}.json`);

    res.json({
      success: true,
      report,
      reportHash,
      ipfsHash,
      ipfsUrl: `https://gateway.pinata.cloud/ipfs/${ipfsHash}`,
      warnings: authCheck.warnings || []
    });

  } catch (error) {
    console.error("Analyze error:", error.message);
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "File too large. Max 5MB." });
    }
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