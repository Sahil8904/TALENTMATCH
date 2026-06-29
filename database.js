const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'database.json');

// Initialize database JSON file
function readDb() {
  if (!fs.existsSync(dbPath)) {
    const initialData = { users: [], jobs: [], applications: [] };
    fs.writeFileSync(dbPath, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  try {
    return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  } catch (e) {
    return { users: [], jobs: [], applications: [] };
  }
}

function writeDb(data) {
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
}

// SQL Query Emulator - Resolves all queries via JSON operations
const query = {
  async get(sql, params = []) {
    const data = readDb();
    
    // 1. SELECT COUNT(*) as count FROM users/jobs/applications
    if (sql.includes('COUNT(*)')) {
      const match = sql.match(/FROM\s+(\w+)/i);
      const table = match ? match[1] : '';
      return { count: data[table] ? data[table].length : 0 };
    }
    
    // 2. SELECT id FROM users WHERE email = ?
    if (sql.includes('SELECT id FROM users WHERE email = ?')) {
      const email = params[0].toLowerCase().trim();
      const user = data.users.find(u => u.email.toLowerCase() === email);
      return user ? { id: user.id } : null;
    }

    // 3. SELECT * FROM users WHERE email = ?
    if (sql.includes('SELECT * FROM users WHERE email = ?')) {
      const email = params[0].toLowerCase().trim();
      const user = data.users.find(u => u.email.toLowerCase() === email);
      return user || null;
    }

    // 4. SELECT id, email, name, role FROM users WHERE id = ?
    if (sql.includes('SELECT id, email, name, role FROM users WHERE id = ?')) {
      const id = parseInt(params[0]);
      const user = data.users.find(u => u.id === id);
      return user ? { id: user.id, email: user.email, name: user.name, role: user.role } : null;
    }

    console.warn("Unhandled GET query in emulator:", sql, params);
    return null;
  },

  async all(sql, params = []) {
    const data = readDb();

    // 1. SELECT * FROM jobs
    if (sql.trim().startsWith('SELECT * FROM jobs')) {
      return data.jobs;
    }

    // 2. SELECT a.*, j.title, j.company, j.logo FROM applications a JOIN jobs j ON a.job_id = j.id WHERE a.user_id = ?
    if (sql.includes('WHERE a.user_id = ?')) {
      const userId = parseInt(params[0]);
      const userApps = data.applications.filter(a => a.user_id === userId);
      return userApps.map(app => {
        const job = data.jobs.find(j => j.id === app.job_id);
        return {
          ...app,
          title: job ? job.title : "Unknown Position",
          company: job ? job.company : "Unknown Company",
          logo: job ? job.logo : "💼"
        };
      });
    }

    // 3. SELECT a.*, j.title, j.company, j.logo FROM applications a JOIN jobs j ON a.job_id = j.id
    if (sql.includes('JOIN jobs j')) {
      return data.applications.map(app => {
        const job = data.jobs.find(j => j.id === app.job_id);
        return {
          ...app,
          title: job ? job.title : "Unknown Position",
          company: job ? job.company : "Unknown Company",
          logo: job ? job.logo : "💼"
        };
      });
    }

    console.warn("Unhandled ALL query in emulator:", sql, params);
    return [];
  },

  async run(sql, params = []) {
    const data = readDb();
    
    // 1. INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)
    if (sql.startsWith('INSERT INTO users')) {
      const id = data.users.length > 0 ? Math.max(...data.users.map(u => u.id)) + 1 : 1;
      const newUser = {
        id,
        email: params[0],
        password: params[1],
        name: params[2],
        role: params[3]
      };
      data.users.push(newUser);
      writeDb(data);
      return { id, changes: 1 };
    }

    // 2. INSERT INTO jobs
    if (sql.startsWith('INSERT INTO jobs')) {
      const newJob = {
        id: params[0],
        title: params[1],
        company: params[2],
        logo: params[3],
        location: params[4],
        type: params[5],
        department: params[6],
        salary: params[7],
        experience: params[8],
        description: params[9],
        requirements: params[10],
        keywords: params[11] // JSON string array
      };
      data.jobs.push(newJob);
      writeDb(data);
      return { id: newJob.id, changes: 1 };
    }

    // 3. INSERT INTO applications
    if (sql.startsWith('INSERT INTO applications')) {
      const newApp = {
        id: params[0],
        job_id: params[1],
        user_id: parseInt(params[2]),
        candidate_name: params[3],
        candidate_email: params[4],
        candidate_phone: params[5],
        applied_date: params[6],
        status: params[7],
        match_score: parseInt(params[8]),
        resume_name: params[9],
        resume_text: params[10],
        matched_keywords: params[11], // JSON string array
        missing_keywords: params[12] // JSON string array
      };
      data.applications.push(newApp);
      writeDb(data);
      return { id: newApp.id, changes: 1 };
    }

    // 4. UPDATE applications SET status = ? WHERE id = ?
    if (sql.startsWith('UPDATE applications SET status = ? WHERE id = ?') || sql.startsWith('UPDATE applications SET status = ? WHERE id = ?')) {
      const status = params[0];
      const id = params[1];
      const app = data.applications.find(a => a.id === id);
      if (app) {
        app.status = status;
        writeDb(data);
        return { changes: 1 };
      }
      return { changes: 0 };
    }

    console.warn("Unhandled RUN query in emulator:", sql, params);
    return { id: null, changes: 0 };
  }
};

// Seeding and initialization helper (triggered automatically on module load)
async function initSchema() {
  console.log('JSON Database initialized at:', dbPath);
  await seedDatabase();
}

async function seedDatabase() {
  try {
    const data = readDb();
    let candidateUserId = null;
    let recruiterUserId = null;

    // Seed default users if empty
    if (data.users.length === 0) {
      console.log('Seeding default users...');
      const passHash = await bcrypt.hash('password123', 10);
      
      const newCand = {
        id: 1,
        email: 'sarah.jenkins@example.com',
        password: passHash,
        name: 'Sarah Jenkins',
        role: 'candidate'
      };
      data.users.push(newCand);
      candidateUserId = 1;

      const newCompany = {
        id: 2,
        email: 'company@example.com',
        password: passHash,
        name: 'Vercel Careers',
        role: 'company'
      };
      data.users.push(newCompany);
      recruiterUserId = 2;
      
      writeDb(data);
      console.log('Users seeded successfully.');
    } else {
      const cand = data.users.find(u => u.email === 'sarah.jenkins@example.com');
      if (cand) candidateUserId = cand.id;
      const comp = data.users.find(u => u.email === 'company@example.com');
      if (comp) recruiterUserId = comp.id;
    }

    // Seed jobs if empty
    if (data.jobs.length === 0) {
      console.log('Seeding default job listings...');
      
      const defaultJobs = [
        {
          id: "job-1",
          title: "Senior Frontend Engineer",
          company: "Vercel",
          logo: "⚡",
          location: "Remote, US",
          type: "Full-time",
          department: "Engineering",
          salary: "$130,000 - $160,000",
          experience: "5+ years",
          description: "We are looking for a Senior Frontend Engineer to help us build the future of the web. In this role, you will work on the core React frameworks, optimize build tools, and craft highly interactive dashboard experiences for Vercel platform users. You will push the boundaries of web performance and serverless rendering.",
          requirements: "Experience with React, Next.js, and TypeScript. In-depth understanding of JavaScript engines, bundlers like Webpack, and CSS frameworks. Passionate about web performance, Core Web Vitals, and responsive UI.",
          keywords: JSON.stringify(["React", "Next.js", "TypeScript", "JavaScript", "CSS", "Tailwind", "Webpack", "Vercel", "Performance", "Lighthouse", "API", "HTML"])
        },
        {
          id: "job-2",
          title: "AI Integration Engineer (Python)",
          company: "OpenAI",
          logo: "🤖",
          location: "San Francisco, CA",
          type: "Full-time",
          department: "AI Engineering",
          salary: "$150,000 - $190,000",
          experience: "3+ years",
          description: "Join the team deploying frontier AI models. You will be responsible for building high-throughput, low-latency API endpoints in Python that integrate large language models into customer-facing applications. You will optimize inference scaling and backend workflows.",
          requirements: "Strong Python programming skills. Experience with FastAPI, Django, or Flask. Knowledge of SQL databases (PostgreSQL) and caching (Redis). Familiarity with Docker, AI model serving, LLMs, and PyTorch is a major plus.",
          keywords: JSON.stringify(["Python", "FastAPI", "Django", "Flask", "PostgreSQL", "Docker", "API", "AI", "LLM", "Redis", "PyTorch", "SQL", "Cloud"])
        },
        {
          id: "job-3",
          title: "Lead Cloud Infrastructure Engineer",
          company: "HashiCorp",
          logo: "☁️",
          location: "Remote, UK",
          type: "Full-time",
          department: "DevOps / SRE",
          salary: "£90,000 - £110,000",
          experience: "6+ years",
          description: "We are looking for an experienced DevOps engineer to run our multi-cloud deployments. You will define infrastructure as code, build automated CI/CD pipelines, and manage container orchestrators to ensure highly available, fault-tolerant platforms.",
          requirements: "Expertise in Terraform and Kubernetes is essential. Proficient in Docker and major cloud platforms (AWS/Azure). Solid understanding of Linux systems, GitHub Actions CI/CD pipelines, and config management (Ansible).",
          keywords: JSON.stringify(["Terraform", "Kubernetes", "Docker", "AWS", "Azure", "CI/CD", "Linux", "GitHub Actions", "Cloud", "Ansible", "Git", "Security"])
        },
        {
          id: "job-4",
          title: "Senior Product Designer",
          company: "Figma",
          logo: "🎨",
          location: "San Francisco, CA (Hybrid)",
          type: "Full-time",
          department: "Design",
          salary: "$125,000 - $155,000",
          experience: "4+ years",
          description: "Design the future of collaborative design tools. You will lead design initiatives from user research, wireframing, high-fidelity UI layout, all the way to interactive prototyping. You will collaborate directly with engineering to expand and maintain our Design System.",
          requirements: "Deep proficiency in Figma and UI/UX design principles. Strong portfolio demonstrating web/mobile user experience design, user research, rapid prototyping, design systems, and visual layouts.",
          keywords: JSON.stringify(["Figma", "UI/UX", "Prototyping", "Design System", "User Research", "Wireframing", "Adobe", "Interaction Design", "Collaboration", "Product Design"])
        },
        {
          id: "job-5",
          title: "Machine Learning Scientist",
          company: "Netflix",
          logo: "🍿",
          location: "Los Gatos, CA",
          type: "Full-time",
          department: "Data Science",
          salary: "$170,000 - $220,000",
          experience: "4+ years",
          description: "Netflix is seeking a Machine Learning Scientist to optimize our recommendation algorithms and artwork personalization pipelines. You will design, train, and deploy deep learning models that process massive amounts of consumer interaction data.",
          requirements: "Strong background in statistics and machine learning algorithms. Proficient in Python, SQL, and data libraries (Pandas, NumPy, Scikit-Learn). Experience training models with TensorFlow, PyTorch or Keras. Knowledge of big data technologies like Spark is highly valued.",
          keywords: JSON.stringify(["Python", "SQL", "Machine Learning", "Deep Learning", "Pandas", "NumPy", "Scikit-Learn", "TensorFlow", "Keras", "Spark", "PyTorch", "Data Science"])
        }
      ];

      data.jobs = defaultJobs;
      writeDb(data);
      console.log('Jobs seeded successfully.');
    }

    // Seed applications if empty
    if (data.applications.length === 0 && candidateUserId) {
      console.log('Seeding default applications...');
      
      const defaultApps = [
        {
          id: "app-1",
          job_id: "job-1",
          user_id: candidateUserId,
          candidate_name: "Sarah Jenkins",
          candidate_email: "sarah.jenkins@example.com",
          candidate_phone: "+1 (555) 234-5678",
          applied_date: "2026-06-25",
          status: "Shortlisted",
          match_score: 83,
          resume_name: "sarah_jenkins_cv.pdf",
          resume_text: `SARAH JENKINS - SENIOR FRONTEND DEVELOPER
          Email: sarah.jenkins@example.com | Phone: +1 (555) 234-5678 | Web: sarahj.dev

          SUMMARY:
          Passionate Frontend Developer with 5+ years of experience specializing in building highly performant, responsive web applications using React and Next.js. Expert in TypeScript and modern JavaScript. Fluent in styling interfaces with CSS and Tailwind CSS. Experienced in code-splitting and optimizing Webpack configurations for lightning-fast speeds.

          TECHNICAL SKILLS:
          - Frameworks: React, Next.js, Vue.js
          - Languages: JavaScript (ES6+), TypeScript, HTML5, CSS3
          - CSS: Tailwind CSS, styled-components, Sass
          - Tooling: Webpack, Vite, Babel, Git, Vercel
          - Optimization: Core Web Vitals, Performance auditing, Lighthouse

          EXPERIENCE:
          Senior Web Engineer | TechCorp Inc. (2023 - Present)
          - Re-architected company platform to Next.js, achieving a 40% improvement in Lighthouse performance scores.
          - Led a team of 4 frontend engineers, designing a custom React-based component library.
          - Integrated third-party REST and GraphQL APIs using TypeScript.
          - Deployed app updates onto Vercel infrastructure, configuring edge middleware.

          Software Developer | WebFlow Systems (2021 - 2023)
          - Developed and maintained critical React dashboard components.
          - Implemented Tailwind CSS for consistent, responsive responsive designs.
          - Set up build automation and Webpack optimization rules to reduce bundle sizes.`,
          matched_keywords: JSON.stringify(["React", "Next.js", "TypeScript", "JavaScript", "CSS", "Tailwind", "Webpack", "Vercel", "Performance", "Lighthouse", "API", "HTML"]),
          missing_keywords: JSON.stringify([])
        },
        {
          id: "app-2",
          job_id: "job-2",
          user_id: candidateUserId,
          candidate_name: "Sarah Jenkins",
          candidate_email: "sarah.jenkins@example.com",
          candidate_phone: "+1 (555) 234-5678",
          applied_date: "2026-06-26",
          status: "Pending",
          match_score: 54,
          resume_name: "john_doe_backend.txt",
          resume_text: `JOHN DOE
          Backend Developer | john.doe@email.com | (555) 876-5432

          PROFESSIONAL SUMMARY:
          Detail-oriented Software Engineer with 3 years of experience. Experienced in server-side programming using Python. Built and deployed web applications and APIs. Skilled in SQL databases and Docker containers.

          CORE COMPETENCIES:
          - Languages: Python, JavaScript, Java, SQL
          - Frameworks: Flask, Express.js
          - Databases: PostgreSQL, SQLite
          - DevOps: Docker, Git, AWS (EC2, S3)
          - Concepts: API design, MVC, RESTful Services

          WORK EXPERIENCE:
          Backend Developer | SoftSolutions Ltd (2024 - Present)
          - Maintained Python-based server scripts using Flask.
          - Optimized PostgreSQL database queries, improving read times by 15%.
          - Designed RESTful API endpoints for client integrations.
          - Used Docker to package applications for cloud deployment on AWS.`,
          matched_keywords: JSON.stringify(["Python", "Flask", "PostgreSQL", "Docker", "API", "SQL", "Cloud"]),
          missing_keywords: JSON.stringify(["FastAPI", "Django", "Redis", "PyTorch", "AI", "LLM"])
        }
      ];

      data.applications = defaultApps;
      writeDb(data);
      console.log('Applications seeded successfully.');
    }
  } catch (err) {
    console.error('Error seeding database:', err);
  }
}

// Automatically initialize db
initSchema();

module.exports = {
  query
};
