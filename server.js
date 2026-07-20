const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const { query } = require('./database');

const app = express();
const PORT = process.env.PORT||8080;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname)));

// Helper to get authenticated user from cookie session
async function getAuthUser(req) {
  const sessionCookie = req.cookies.user_session;
  if (!sessionCookie) return null;
  try {
    const sessionData = JSON.parse(Buffer.from(sessionCookie, 'base64').toString('utf8'));
    // Verify user still exists
    const user = await query.get('SELECT id, email, name, role FROM users WHERE id = ?', [sessionData.id]);
    return user || null;
  } catch (err) {
    return null;
  }
}

// Authentication Middlewares
async function requireAuth(req, res, next) {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
  }
  req.user = user;
  next();
}

async function requireCompany(req, res, next) {
  const user = await getAuthUser(req);
  if (!user || user.role !== 'company') {
    return res.status(403).json({ error: 'Forbidden. Access restricted to recruiters.' });
  }
  req.user = user;
  next();
}

// ==========================================================================
// Authentication Endpoints
// ==========================================================================

// Register Route
app.post('/api/auth/register', async (req, res) => {
  const { email, password, name, role } = req.body;
  if (!email || !password || !name || !role) {
    return res.status(400).json({ error: 'All fields are required.' });
  }
  if (role !== 'candidate' && role !== 'company') {
    return res.status(400).json({ error: 'Invalid user role selection.' });
  }

  try {
    const existing = await query.get('SELECT id FROM users WHERE email = ?', [email.toLowerCase().trim()]);
    if (existing) {
      return res.status(400).json({ error: 'Email address already in use.' });
    }

    const passHash = await bcrypt.hash(password, 10);
    const result = await query.run(
      'INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)',
      [email.toLowerCase().trim(), passHash, name.trim(), role]
    );

    const user = { id: result.id, email: email.toLowerCase().trim(), name: name.trim(), role };
    const base64Session = Buffer.from(JSON.stringify(user)).toString('base64');
    
    res.cookie('user_session', base64Session, { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 });
    return res.json({ success: true, user });
  } catch (err) {
    return res.status(500).json({ error: 'Database registry error: ' + err.message });
  }
});

// Login Route
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const user = await query.get('SELECT * FROM users WHERE email = ?', [email.toLowerCase().trim()]);
    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    const safeUser = { id: user.id, email: user.email, name: user.name, role: user.role };
    const base64Session = Buffer.from(JSON.stringify(safeUser)).toString('base64');
    
    res.cookie('user_session', base64Session, { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 });
    return res.json({ success: true, user: safeUser });
  } catch (err) {
    return res.status(500).json({ error: 'Database login query error: ' + err.message });
  }
});

// Logout Route
app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('user_session');
  return res.json({ success: true });
});

// Current User Route
app.get('/api/auth/me', async (req, res) => {
  const user = await getAuthUser(req);
  return res.json({ user });
});

// ==========================================================================
// Jobs Endpoints
// ==========================================================================

// Get All Jobs
app.get('/api/jobs', async (req, res) => {
  try {
    const jobs = await query.all('SELECT * FROM jobs');
    const parsedJobs = jobs.map(j => ({
      ...j,
      keywords: JSON.parse(j.keywords || '[]')
    }));
    return res.json(parsedJobs);
  } catch (err) {
    return res.status(500).json({ error: 'Database error fetching jobs: ' + err.message });
  }
});

// Create Job (Company Only)
app.post('/api/jobs', requireCompany, async (req, res) => {
  const { title, company, logo, location, type, department, salary, experience, description, requirements, keywords } = req.body;
  
  if (!title || !company || !description || !requirements || !keywords || keywords.length === 0) {
    return res.status(400).json({ error: 'Missing required vacancy fields.' });
  }

  const jobId = 'job-' + Date.now();
  try {
    await query.run(
      `INSERT INTO jobs (id, title, company, logo, location, type, department, salary, experience, description, requirements, keywords)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        jobId,
        title.trim(),
        company.trim(),
        logo || company.trim().substring(0,1).toUpperCase(),
        location.trim(),
        type,
        department,
        salary || 'Undisclosed',
        experience || 'Not specified',
        description.trim(),
        requirements.trim(),
        JSON.stringify(keywords)
      ]
    );
    return res.json({ success: true, jobId });
  } catch (err) {
    return res.status(500).json({ error: 'Database error posting job: ' + err.message });
  }
});

// ==========================================================================
// Applications Endpoints
// ==========================================================================

// Get Applications
app.get('/api/applications', requireAuth, async (req, res) => {
  try {
    let apps;
    if (req.user.role === 'candidate') {
      apps = await query.all(
        `SELECT a.*, j.title, j.company, j.logo 
         FROM applications a 
         JOIN jobs j ON a.job_id = j.id 
         WHERE a.user_id = ?`,
        [req.user.id]
      );
    } else {
      // Recruiter receives all applications (join job title)
      apps = await query.all(
        `SELECT a.*, j.title, j.company, j.logo 
         FROM applications a 
         JOIN jobs j ON a.job_id = j.id`
      );
    }

    const parsedApps = apps.map(a => ({
      ...a,
      matchedKeywords: JSON.parse(a.matched_keywords || '[]'),
      missingKeywords: JSON.parse(a.missing_keywords || '[]')
    }));

    return res.json(parsedApps);
  } catch (err) {
    return res.status(500).json({ error: 'Database error loading applications: ' + err.message });
  }
});

// Create Application (Candidate Only)
app.post('/api/applications', requireAuth, async (req, res) => {
  const { jobId, candidateName, candidateEmail, candidatePhone, matchScore, resumeName, resumeText, matchedKeywords, missingKeywords } = req.body;

  if (req.user.role !== 'candidate') {
    return res.status(403).json({ error: 'Only job seekers can apply for positions.' });
  }
  if (!jobId || !candidateName || !candidateEmail || !resumeText) {
    return res.status(400).json({ error: 'Missing mandatory application details.' });
  }

  const appId = 'app-' + Date.now();
  const appliedDate = new Date().toISOString().split('T')[0];

  try {
    await query.run(
      `INSERT INTO applications (id, job_id, user_id, candidate_name, candidate_email, candidate_phone, applied_date, status, match_score, resume_name, resume_text, matched_keywords, missing_keywords)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        appId,
        jobId,
        req.user.id,
        candidateName.trim(),
        candidateEmail.trim().toLowerCase(),
        candidatePhone ? candidatePhone.trim() : '',
        appliedDate,
        'Pending',
        matchScore,
        resumeName,
        resumeText,
        JSON.stringify(matchedKeywords || []),
        JSON.stringify(missingKeywords || [])
      ]
    );
    return res.json({ success: true, appId });
  } catch (err) {
    return res.status(500).json({ error: 'Database error saving application: ' + err.message });
  }
});

// Update Application Status (Company Only)
app.patch('/api/applications/:id/status', requireCompany, async (req, res) => {
  const appId = req.params.id;
  const { status } = req.body;

  if (!status || !['Pending', 'Shortlisted', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid application status selection.' });
  }

  try {
    const result = await query.run(
      'UPDATE applications SET status = ? WHERE id = ?',
      [status, appId]
    );

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Application record not found.' });
    }

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Database error updating status: ' + err.message });
  }
});

// Catch-all route to serve index.html for SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`TalentMatch server running at: http://localhost:${PORT}`);
});
