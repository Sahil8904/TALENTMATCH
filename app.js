// Initialize PDF.js worker
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
}

// Global Application State
let state = {
  jobs: [],
  applications: [],
  currentUser: null, // Loaded via API session
  selectedJobId: null,
  activeTab: "job-seeker-view",
  sandboxResumeText: "",
  sandboxResumeName: "",
  uploadedResumeText: "",
  uploadedResumeName: ""
};

// Chart Instance Keeper
let skillsChartInstance = null;

// ==========================================================================
// Authentication & Session REST API Calls
// ==========================================================================

async function checkSession() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    
    if (data.user) {
      state.currentUser = data.user;
      showAppScreen();
    } else {
      state.currentUser = null;
      showAuthScreen();
    }
  } catch (err) {
    console.error('Session check failure:', err);
    showAuthScreen();
  }
}

function showAuthScreen() {
  document.getElementById("auth-screen").classList.remove("d-none");
  document.getElementById("app-container").classList.add("d-none");
}

function showAppScreen() {
  document.getElementById("auth-screen").classList.add("d-none");
  document.getElementById("app-container").classList.remove("d-none");
  
  // Set profile widget labels
  document.getElementById("profile-name").textContent = state.currentUser.name;
  document.getElementById("profile-role").textContent = state.currentUser.role === 'seeker' ? 'Candidate' : (state.currentUser.role === 'company' ? 'Recruiter' : 'User');
  document.getElementById("avatar-char").textContent = state.currentUser.name.charAt(0).toUpperCase();

  // Adjust navigation view lists depending on user role
  const jobsNav = document.getElementById("nav-jobs");
  const recruiterNav = document.getElementById("nav-recruiter");
  const headerActionBtn = document.getElementById("header-action-btn");

  if (state.currentUser.role === 'company') {
    jobsNav.classList.add("d-none");
    recruiterNav.classList.remove("d-none");
    headerActionBtn.innerHTML = `<i class="fa-solid fa-plus"></i> Post Job`;
    handleNavigation("recruiter-view");
  } else {
    jobsNav.classList.remove("d-none");
    recruiterNav.classList.add("d-none");
    headerActionBtn.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> Upload CV`;
    handleNavigation("job-seeker-view");
  }
}

window.switchAuthMode = function(mode) {
  const loginForm = document.getElementById("login-form");
  const registerForm = document.getElementById("register-form");
  const tabLogin = document.getElementById("tab-login");
  const tabRegister = document.getElementById("tab-register");

  if (mode === 'login') {
    loginForm.classList.remove("d-none");
    registerForm.classList.add("d-none");
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
  } else {
    loginForm.classList.add("d-none");
    registerForm.classList.remove("d-none");
    tabLogin.classList.remove("active");
    tabRegister.classList.add("active");
  }
};

async function handleLogin(email, password) {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    
    if (res.ok) {
      state.currentUser = data.user;
      showAppScreen();
    } else {
      alert(data.error || 'Authentication failed.');
    }
  } catch (err) {
    alert('Server communication error during login: ' + err.message);
  }
}

async function handleRegister(name, email, password, role) {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, role })
    });
    const data = await res.json();

    if (res.ok) {
      state.currentUser = data.user;
      showAppScreen();
    } else {
      alert(data.error || 'Registration failed.');
    }
  } catch (err) {
    alert('Server communication error during register: ' + err.message);
  }
}

async function handleLogout() {
  try {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    if (res.ok) {
      state.currentUser = null;
      // Clear local inputs
      document.getElementById("login-form").reset();
      document.getElementById("register-form").reset();
      showAuthScreen();
    }
  } catch (err) {
    console.error('Logout error:', err);
  }
}

// ==========================================================================
// REST API Data Pulls
// ==========================================================================

async function loadJobs() {
  try {
    const res = await fetch('/api/jobs');
    state.jobs = await res.json();
  } catch (err) {
    console.error('Error loading jobs:', err);
  }
}

async function loadApplications() {
  try {
    const res = await fetch('/api/applications');
    state.applications = await res.json();
  } catch (err) {
    console.error('Error loading applications:', err);
  }
}

// ==========================================================================
// Matching Engine
// ==========================================================================
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function calculateScore(resumeText, keywords) {
  if (!resumeText || !keywords || keywords.length === 0) {
    return { score: 0, matched: [], missing: [...keywords] };
  }

  const resumeLower = resumeText.toLowerCase();
  const matched = [];
  const missing = [];

  keywords.forEach(kw => {
    const kwLower = kw.toLowerCase();
    const escapedKw = escapeRegExp(kwLower);
    
    const wordBoundaryRegex = new RegExp(`\\b${escapedKw}\\b`, 'i');
    const isMatch = wordBoundaryRegex.test(resumeLower) || resumeLower.includes(kwLower);
    
    if (isMatch) {
      matched.push(kw);
    } else {
      missing.push(kw);
    }
  });

  const score = Math.round((matched.length / keywords.length) * 100);
  return { score, matched, missing };
}

function analyzeSkillCategories(matchedList, missingList) {
  const categories = {
    "Frontend": ["react", "next.js", "typescript", "javascript", "css", "tailwind", "webpack", "figma", "ui/ux", "html", "prototyping", "design system", "wireframing"],
    "Backend / AI": ["python", "fastapi", "django", "flask", "postgresql", "redis", "pytorch", "sql", "ai", "llm", "tensorflow", "keras", "spark", "machine learning", "deep learning"],
    "DevOps / Infrastructure": ["terraform", "kubernetes", "docker", "aws", "azure", "ci/cd", "github actions", "linux", "ansible", "git", "cloud", "security"]
  };

  const scores = {};
  
  for (const [catName, keywords] of Object.entries(categories)) {
    const matchedCount = matchedList.filter(kw => keywords.includes(kw.toLowerCase())).length;
    const missingCount = missingList.filter(kw => keywords.includes(kw.toLowerCase())).length;
    const total = matchedCount + missingCount;
    
    scores[catName] = total > 0 ? Math.round((matchedCount / total) * 100) : 0;
  }

  return scores;
}

function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

function highlightKeywordsHTML(text, matchedKeywords) {
  let escaped = escapeHTML(text);
  if (!matchedKeywords || matchedKeywords.length === 0) return escaped;

  const sorted = [...matchedKeywords].sort((a, b) => b.length - a.length);

  sorted.forEach(kw => {
    const escapedKw = escapeRegExp(escapeHTML(kw));
    const regex = new RegExp(`\\b(${escapedKw})\\b`, 'gi');
    
    if (/[^a-zA-Z0-9]/.test(kw)) {
      const subRegex = new RegExp(`(${escapedKw})`, 'gi');
      escaped = escaped.replace(subRegex, `<span class="highlight-match">$1</span>`);
    } else {
      escaped = escaped.replace(regex, `<span class="highlight-match">$1</span>`);
    }
  });

  return escaped;
}

function generateRecommendations(missingKeywords, score) {
  const list = [];
  if (score === 100) {
    list.push("Outstanding match! Your profile aligns perfectly with the requirements. Apply immediately.");
    return list;
  }
  
  if (missingKeywords.length > 0) {
    const subset = missingKeywords.slice(0, 3).join(", ");
    list.push(`Consider adding practical experience or training in: <strong>${subset}</strong>.`);
    list.push(`Include specific projects where you utilized <strong>${missingKeywords[0]}</strong> to demonstrate proficiency.`);
  }
  
  if (score < 50) {
    list.push("Highlight transferable backend or architectural skills to offset gaps in domain-specific libraries.");
  } else {
    list.push("Format your resume accomplishments using the STAR method (Situation, Task, Action, Result) with core keywords.");
  }
  return list;
}

// ==========================================================================
// File Upload & Text Extract Logic
// ==========================================================================
function parseFile(file, callback) {
  const extension = file.name.split('.').pop().toLowerCase();
  
  if (extension === 'txt') {
    const reader = new FileReader();
    reader.onload = function(e) {
      callback(e.target.result, file.name);
    };
    reader.readAsText(file);
  } else if (extension === 'pdf') {
    const reader = new FileReader();
    reader.onload = function() {
      const typedarray = new Uint8Array(this.result);
      
      pdfjsLib.getDocument(typedarray).promise.then(pdf => {
        let maxPages = pdf.numPages;
        let countPromises = [];
        
        for (let j = 1; j <= maxPages; j++) {
          let pagePromise = pdf.getPage(j).then(page => {
            return page.getTextContent().then(textContent => {
              return textContent.items.map(item => item.str).join(' ');
            });
          });
          countPromises.push(pagePromise);
        }
        
        Promise.all(countPromises).then(texts => {
          callback(texts.join('\n'), file.name);
        }).catch(err => {
          alert("Error extracting PDF text: " + err.message);
        });
      }).catch(err => {
        alert("Failed to load PDF file structure: " + err.message);
      });
    };
    reader.readAsArrayBuffer(file);
  } else {
    alert("Unsupported file format. Please upload a .txt or .pdf file.");
  }
}

// ==========================================================================
// Navigation & Theme
// ==========================================================================
async function handleNavigation(tabId) {
  state.activeTab = tabId;
  
  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.remove("active");
    if (item.getAttribute("data-target") === tabId) {
      item.classList.add("active");
    }
  });

  document.querySelectorAll(".view-panel").forEach(panel => {
    panel.classList.remove("active");
  });
  const activePanel = document.getElementById(tabId);
  activePanel.classList.add("active");

  if (tabId === "job-seeker-view") {
    await loadJobs();
    await loadApplications();
    renderJobSeekerView();
  } else if (tabId === "recruiter-view") {
    await loadJobs();
    await loadApplications();
    renderRecruiterView();
  } else if (tabId === "sandbox-view") {
    await loadJobs();
    renderSandboxView();
  }
}

function toggleTheme() {
  document.body.classList.toggle("dark-theme");
  const isDark = document.body.classList.contains("dark-theme");
  const icon = document.querySelector("#theme-toggle i");
  if (isDark) {
    icon.className = "fa-solid fa-sun";
  } else {
    icon.className = "fa-solid fa-moon";
  }
}

// ==========================================================================
// VIEW RENDERING: JOB SEEKER
// ==========================================================================
function renderJobSeekerView() {
  const cardsList = document.getElementById("job-cards-list");
  cardsList.innerHTML = "";
  
  const searchVal = document.getElementById("job-search-input").value.toLowerCase();
  const deptVal = document.getElementById("filter-dept").value;
  const typeVal = document.getElementById("filter-type").value;
  
  const filteredJobs = state.jobs.filter(job => {
    const matchesSearch = job.title.toLowerCase().includes(searchVal) || 
                          job.company.toLowerCase().includes(searchVal) ||
                          job.requirements.toLowerCase().includes(searchVal);
    const matchesDept = deptVal === "all" || job.department === deptVal;
    const matchesType = typeVal === "all" || 
                        (typeVal === "Remote" && job.location.toLowerCase().includes("remote")) ||
                        (typeVal === "Full-time" && job.type === "Full-time");
    return matchesSearch && matchesDept && matchesType;
  });

  document.getElementById("job-count").textContent = filteredJobs.length;

  if (filteredJobs.length === 0) {
    cardsList.innerHTML = `<div class="empty-state mini"><i class="fa-solid fa-ghost"></i><p>No matching vacancies found.</p></div>`;
    renderEmptyJobDetail();
    return;
  }

  filteredJobs.forEach(job => {
    const div = document.createElement("div");
    div.className = `job-card ${state.selectedJobId === job.id ? 'active' : ''}`;
    
    // Look up applicant score
    const userApp = state.applications.find(app => app.job_id === job.id && app.candidate_email === state.currentUser.email);
    let scoreBadgeHTML = "";
    if (userApp) {
      let scoreClass = "match-low";
      if (userApp.match_score >= 75) scoreClass = "match-high";
      else if (userApp.match_score >= 50) scoreClass = "match-mid";
      
      scoreBadgeHTML = `
        <div class="job-card-score">
          <div class="score-badge-mini ${scoreClass}">${userApp.match_score}%</div>
        </div>
      `;
    }

    div.innerHTML = `
      <div class="job-card-header">
        <div class="job-company-info">
          <div class="job-logo">${job.logo}</div>
          <div>
            <h4 class="job-title">${job.title}</h4>
            <span class="job-company">${job.company}</span>
          </div>
        </div>
        ${scoreBadgeHTML}
      </div>
      <div class="job-card-details">
        <span><i class="fa-solid fa-location-dot"></i> ${job.location}</span>
        <span><i class="fa-solid fa-money-bill-wave"></i> ${job.salary}</span>
        <span class="job-badge">${job.type}</span>
      </div>
    `;
    
    div.onclick = () => {
      state.selectedJobId = job.id;
      document.querySelectorAll(".job-card").forEach(el => el.classList.remove("active"));
      div.classList.add("active");
      renderJobDetail(job);
    };

    cardsList.appendChild(div);
  });

  if (!state.selectedJobId && filteredJobs.length > 0) {
    state.selectedJobId = filteredJobs[0].id;
    renderJobDetail(filteredJobs[0]);
    setTimeout(() => {
      const cards = document.querySelectorAll(".job-card");
      if (cards.length > 0) cards[0].classList.add("active");
    }, 50);
  } else if (state.selectedJobId) {
    const selectedJob = state.jobs.find(j => j.id === state.selectedJobId);
    if (selectedJob) renderJobDetail(selectedJob);
  }

  renderSeekerApplicationsTable();
}

function renderEmptyJobDetail() {
  document.getElementById("job-detail-panel").innerHTML = `
    <div class="empty-state">
      <i class="fa-solid fa-briefcase"></i>
      <h3>Select a job to view details</h3>
      <p>Click on any job posting on the left to see the description, requirements, and run AI resume matching.</p>
    </div>
  `;
}

function renderJobDetail(job) {
  const panel = document.getElementById("job-detail-panel");
  
  const existingApp = state.applications.find(app => app.job_id === job.id && app.candidate_email === state.currentUser.email);
  
  let applicationActionHTML = "";
  let screenerWidgetHTML = "";

  if (existingApp) {
    let statusClass = "badge-pending";
    if (existingApp.status === "Shortlisted") statusClass = "badge-shortlisted";
    if (existingApp.status === "Rejected") statusClass = "badge-rejected";

    screenerWidgetHTML = `
      <div class="detail-screener-widget">
        <div class="screener-widget-info">
          <h4>Your Match Results</h4>
          <p>Applied on: <strong>${existingApp.applied_date}</strong>. Status: <span class="badge ${statusClass}">${existingApp.status}</span></p>
          <p class="mt-2 text-muted">Resume analyzed: ${existingApp.resume_name}</p>
        </div>
        <div class="screener-widget-score">
          <div class="score-badge match-${existingApp.match_score >= 75 ? 'high' : (existingApp.match_score >= 50 ? 'mid' : 'low')}">${existingApp.match_score}%</div>
        </div>
      </div>
    `;
    applicationActionHTML = `
      <button class="btn btn-secondary w-100" disabled>
        <i class="fa-solid fa-check"></i> Already Applied
      </button>
    `;
  } else {
    let matchGlowHTML = "";
    let scoreDisplayHTML = `<p>Screen your resume against keywords to estimate your match score instantly.</p>`;
    
    if (state.uploadedResumeText) {
      const match = calculateScore(state.uploadedResumeText, job.keywords);
      let matchClass = "match-low";
      if (match.score >= 75) matchClass = "match-high";
      else if (match.score >= 50) matchClass = "match-mid";

      matchGlowHTML = `style="border-color: var(--primary); background: linear-gradient(135deg, rgba(139, 92, 246, 0.02), rgba(8, 145, 178, 0.02));"`;
      scoreDisplayHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
          <div>
            <h4 class="text-success"><i class="fa-solid fa-square-check"></i> Resume Screened Successfully</h4>
            <p class="text-muted" style="margin-top:2px;">File: ${state.uploadedResumeName}</p>
          </div>
          <div class="score-badge ${matchClass}" style="font-size:1rem; padding: 12px 18px; width:auto; height:auto;">${match.score}% Match</div>
        </div>
      `;
    }

    screenerWidgetHTML = `
      <div class="detail-screener-widget" ${matchGlowHTML}>
        <div class="screener-widget-info" style="padding-right:0; width:100%;">
          ${scoreDisplayHTML}
        </div>
      </div>
      
      <div class="detail-section">
        <h4>Upload Resume to Apply</h4>
        <div class="seeker-upload-box" id="seeker-upload-trigger">
          <i class="fa-solid fa-cloud-arrow-up" style="font-size:1.8rem; color:var(--primary); margin-bottom:8px; display:block;"></i>
          <p id="seeker-upload-status">${state.uploadedResumeName ? `Change file: <strong>${state.uploadedResumeName}</strong>` : 'Upload PDF/TXT Resume'}</p>
          <input type="file" id="seeker-file-input" accept=".pdf,.txt" class="d-none">
        </div>
      </div>
    `;

    applicationActionHTML = `
      <button class="btn btn-primary w-100 mt-2" id="btn-submit-seeker-app">
        <i class="fa-solid fa-paper-plane"></i> Submit Application
      </button>
    `;
  }

  panel.innerHTML = `
    <div class="detail-header">
      <div class="detail-company-section">
        <div class="detail-logo">${job.logo}</div>
        <div>
          <h2 class="detail-title">${job.title}</h2>
          <div class="detail-subtitle">${job.company} &bull; ${job.department}</div>
        </div>
      </div>
    </div>
    <div class="detail-body">
      <div class="detail-meta-grid">
        <div class="meta-item">
          <span class="meta-label">Location</span>
          <span class="meta-value">${job.location}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Salary Range</span>
          <span class="meta-value">${job.salary}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Experience</span>
          <span class="meta-value">${job.experience}</span>
        </div>
      </div>

      <div class="detail-section">
        <h4>Job Description</h4>
        <p>${job.description}</p>
      </div>

      <div class="detail-section">
        <h4>Minimum Requirements</h4>
        <p>${job.requirements}</p>
      </div>

      <div class="detail-section">
        <h4>Target Skills Wanted</h4>
        <div style="display:flex; flex-wrap:wrap; gap:8px;">
          ${job.keywords.map(kw => `<span class="keyword-tag" style="background: rgba(0,0,0,0.02); border: 1px solid var(--border-color); border-radius:6px; font-size:0.75rem; padding: 4px 10px; color:var(--text-main);">${kw}</span>`).join('')}
        </div>
      </div>

      ${screenerWidgetHTML}
      ${applicationActionHTML}
    </div>
  `;

  const uploadTrigger = document.getElementById("seeker-upload-trigger");
  const fileInput = document.getElementById("seeker-file-input");
  
  if (uploadTrigger && fileInput) {
    uploadTrigger.onclick = () => fileInput.click();
    fileInput.onchange = (e) => {
      if (e.target.files.length > 0) {
        document.getElementById("seeker-upload-status").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Parsing document...`;
        parseFile(e.target.files[0], (extractedText, filename) => {
          state.uploadedResumeText = extractedText;
          state.uploadedResumeName = filename;
          renderJobDetail(job);
        });
      }
    };
  }

  const btnSubmitApp = document.getElementById("btn-submit-seeker-app");
  if (btnSubmitApp) {
    btnSubmitApp.onclick = async () => {
      if (!state.uploadedResumeText) {
        alert("Please upload a resume (.txt or .pdf) before submitting your application.");
        return;
      }

      const match = calculateScore(state.uploadedResumeText, job.keywords);
      
      try {
        const res = await fetch('/api/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jobId: job.id,
            candidateName: state.currentUser.name,
            candidateEmail: state.currentUser.email,
            candidatePhone: "+1 (555) 234-5678",
            matchScore: match.score,
            resumeName: state.uploadedResumeName,
            resumeText: state.uploadedResumeText,
            matchedKeywords: match.matched,
            missingKeywords: match.missing
          })
        });

        if (res.ok) {
          state.uploadedResumeText = "";
          state.uploadedResumeName = "";
          alert("Application submitted successfully!");
          await loadApplications();
          renderJobSeekerView();
        } else {
          const data = await res.json();
          alert("Failed to submit: " + data.error);
        }
      } catch (err) {
        alert("Server error submitting application: " + err.message);
      }
    };
  }
}

function renderSeekerApplicationsTable() {
  const list = document.getElementById("seeker-applications-list");
  list.innerHTML = "";
  
  const seekerApps = state.applications.filter(app => app.candidate_email === state.currentUser.email);
  
  if (seekerApps.length === 0) {
    list.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 24px; color:var(--text-muted);">You haven't applied for any jobs yet. Browse listings above and apply.</td></tr>`;
    return;
  }

  seekerApps.forEach(app => {
    let statusClass = "badge-pending";
    if (app.status === "Shortlisted") statusClass = "badge-shortlisted";
    if (app.status === "Rejected") statusClass = "badge-rejected";

    let scoreClass = "match-low";
    if (app.match_score >= 75) scoreClass = "match-high";
    else if (app.match_score >= 50) scoreClass = "match-mid";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${app.title}</strong></td>
      <td>${app.company}</td>
      <td>${app.applied_date}</td>
      <td><span class="score-badge ${scoreClass}">${app.match_score}%</span></td>
      <td><span class="badge ${statusClass}">${app.status}</span></td>
      <td>
        <button class="btn btn-secondary" style="font-size:0.75rem; padding: 4px 10px;" onclick="viewApplicationFeedback('${app.id}')">
          <i class="fa-solid fa-chart-line"></i> View Feedback
        </button>
      </td>
    `;
    list.appendChild(tr);
  });
}

window.viewApplicationFeedback = function(appId) {
  const app = state.applications.find(a => a.id === appId);
  if (!app) return;
  
  const content = document.getElementById("modal-report-content");
  
  let statusBadge = "badge-pending";
  if (app.status === "Shortlisted") statusBadge = "badge-shortlisted";
  if (app.status === "Rejected") statusBadge = "badge-rejected";

  const recommendations = generateRecommendations(app.missingKeywords, app.match_score);

  content.innerHTML = `
    <div class="candidate-report-header">
      <div class="cand-profile-summary">
        <h3>Application Feedback &bull; ${app.title}</h3>
        <div class="cand-profile-meta">
          <span><i class="fa-solid fa-user"></i> ${app.candidate_name}</span>
          <span><i class="fa-solid fa-envelope"></i> ${app.candidate_email}</span>
          <span><i class="fa-solid fa-calendar"></i> Applied: ${app.applied_date}</span>
        </div>
      </div>
      <div>
        <span class="badge ${statusBadge}" style="font-size: 0.95rem; padding: 6px 12px;">Status: ${app.status}</span>
      </div>
    </div>

    <div class="score-overview-section" style="margin-top:20px;">
      <div class="score-radial-wrapper" style="width:90px; height:90px;">
        <svg class="progress-ring" width="90" height="90">
          <circle class="progress-ring-bg" stroke="rgba(0,0,0,0.06)" stroke-width="6" fill="transparent" r="38" cx="45" cy="45"/>
          <circle class="progress-ring-bar" stroke="${app.match_score >= 75 ? '#10b981' : (app.match_score >= 50 ? '#f59e0b' : '#f43f5e')}" stroke-width="6" fill="transparent" r="38" cx="45" cy="45" style="stroke-dasharray: ${2 * Math.PI * 38}; stroke-dashoffset: ${2 * Math.PI * 38 * (1 - app.match_score/100)}"/>
        </svg>
        <div class="score-display">
          <span class="score-value" style="font-size:1.3rem;">${app.match_score}%</span>
        </div>
      </div>
      <div class="score-status-summary">
        <h4>Keyword Relevance Verdict</h4>
        <p>Your resume matched <strong>${app.matchedKeywords.length}</strong> of the <strong>${app.matchedKeywords.length + app.missingKeywords.length}</strong> target skills wanted.</p>
      </div>
    </div>

    <div class="keywords-analysis-section">
      <h4>Skills Breakdown</h4>
      <div class="badge-group-title text-success"><i class="fa-solid fa-circle-check"></i> Skills Matched (${app.matchedKeywords.length})</div>
      <div class="badge-cloud success-cloud">
        ${app.matchedKeywords.length > 0 ? app.matchedKeywords.map(kw => `<span class="keyword-tag">${kw}</span>`).join('') : '<span class="text-muted">No matching keywords.</span>'}
      </div>

      <div class="badge-group-title text-danger"><i class="fa-solid fa-circle-xmark"></i> Skills Missing (${app.missingKeywords.length})</div>
      <div class="badge-cloud danger-cloud">
        ${app.missingKeywords.length > 0 ? app.missingKeywords.map(kw => `<span class="keyword-tag">${kw}</span>`).join('') : '<span class="text-muted">No missing keywords! Perfect match.</span>'}
      </div>
    </div>

    <div class="recommendations-box">
      <h4><i class="fa-solid fa-lightbulb"></i> How to Improve Your Score</h4>
      <ul>
        ${recommendations.map(rec => `<li>${rec}</li>`).join('')}
      </ul>
    </div>
  `;

  const modal = document.getElementById("candidate-report-modal");
  modal.classList.add("active");
};

// ==========================================================================
// VIEW RENDERING: RECRUITER
// ==========================================================================
let recruiterSelectedJobId = null;

function renderRecruiterView() {
  const activeJobsCount = state.jobs.length;
  const totalAppsCount = state.applications.length;
  const shortlistedCount = state.applications.filter(a => a.status === "Shortlisted").length;
  
  let sumScore = 0;
  state.applications.forEach(a => sumScore += a.match_score);
  const avgScore = totalAppsCount > 0 ? Math.round(sumScore / totalAppsCount) : 0;

  document.getElementById("stat-active-jobs").textContent = activeJobsCount;
  document.getElementById("stat-total-applicants").textContent = totalAppsCount;
  document.getElementById("stat-shortlisted").textContent = shortlistedCount;
  document.getElementById("stat-avg-score").textContent = avgScore + "%";

  const jobsListBody = document.getElementById("recruiter-jobs-list");
  jobsListBody.innerHTML = "";

  state.jobs.forEach(job => {
    const jobApps = state.applications.filter(a => a.job_id === job.id);
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    if (recruiterSelectedJobId === job.id) {
      tr.style.backgroundColor = "rgba(139, 92, 246, 0.05)";
      tr.style.borderLeft = "3px solid var(--primary)";
    }

    tr.innerHTML = `
      <td><strong>${job.title}</strong><br><span style="font-size:0.75rem; color:var(--text-muted);">${job.company}</span></td>
      <td>${job.department}</td>
      <td><span class="badge badge-secondary" style="background-color:rgba(0,0,0,0.03); color:var(--text-main);">${jobApps.length} Candidates</span></td>
      <td><span class="badge badge-shortlisted">Active</span></td>
      <td>
        <button class="btn btn-secondary" style="font-size:0.75rem; padding: 4px 10px;" onclick="event.stopPropagation(); recruiterSelectedJobId='${job.id}'; renderRecruiterView();">
          <i class="fa-solid fa-users"></i> Review
        </button>
      </td>
    `;
    
    tr.onclick = () => {
      recruiterSelectedJobId = job.id;
      renderRecruiterView();
    };

    jobsListBody.appendChild(tr);
  });

  renderRecruiterApplicantsList();
}

function renderRecruiterApplicantsList() {
  const applicantsWrapper = document.getElementById("recruiter-applicants-list");
  const headerTitle = document.getElementById("recruiter-selected-job-title");
  const headerCount = document.getElementById("recruiter-selected-job-count");

  if (!recruiterSelectedJobId) {
    headerTitle.textContent = "Select a Job Posting";
    headerCount.textContent = "0 Candidates";
    applicantsWrapper.innerHTML = `
      <div class="empty-state mini">
        <i class="fa-solid fa-users"></i>
        <p>Select an active job posting on the left to see applicant match scores.</p>
      </div>
    `;
    return;
  }

  const job = state.jobs.find(j => j.id === recruiterSelectedJobId);
  const jobApps = state.applications.filter(a => a.job_id === recruiterSelectedJobId);
  
  jobApps.sort((a, b) => b.match_score - a.match_score);

  headerTitle.textContent = job ? job.title : "Applicants";
  headerCount.textContent = `${jobApps.length} Candidate${jobApps.length === 1 ? '' : 's'}`;

  if (jobApps.length === 0) {
    applicantsWrapper.innerHTML = `
      <div class="empty-state mini">
        <i class="fa-solid fa-ghost"></i>
        <p>No candidates have applied for this position yet.</p>
      </div>
    `;
    return;
  }

  applicantsWrapper.innerHTML = "";
  jobApps.forEach(app => {
    const div = document.createElement("div");
    div.className = "candidate-card";
    
    let scoreClass = "match-low";
    if (app.match_score >= 75) scoreClass = "match-high";
    else if (app.match_score >= 50) scoreClass = "match-mid";

    let statusIndicator = "";
    if (app.status === "Shortlisted") {
      statusIndicator = `<span class="badge badge-shortlisted" style="font-size:0.7rem; padding: 2px 6px;"><i class="fa-solid fa-check"></i> Shortlist</span>`;
    } else if (app.status === "Rejected") {
      statusIndicator = `<span class="badge badge-rejected" style="font-size:0.7rem; padding: 2px 6px;"><i class="fa-solid fa-xmark"></i> Rejected</span>`;
    }

    div.innerHTML = `
      <div class="candidate-meta-info">
        <div style="display:flex; align-items:center; gap:8px;">
          <h4 class="candidate-name">${app.candidate_name}</h4>
          ${statusIndicator}
        </div>
        <span class="candidate-date">${app.candidate_email} &bull; Applied: ${app.applied_date}</span>
      </div>
      <div class="candidate-match">
        <div class="score-badge ${scoreClass}">${app.match_score}%</div>
        <i class="fa-solid fa-chevron-right text-muted" style="font-size:0.8rem;"></i>
      </div>
    `;

    div.onclick = () => {
      openCandidateScreenerReport(app);
    };

    applicantsWrapper.appendChild(div);
  });
}

function openCandidateScreenerReport(app) {
  const content = document.getElementById("modal-report-content");
  
  let statusBadge = "badge-pending";
  if (app.status === "Shortlisted") statusBadge = "badge-shortlisted";
  if (app.status === "Rejected") statusBadge = "badge-rejected";

  const highlightedText = highlightKeywordsHTML(app.resume_text, app.matchedKeywords);

  content.innerHTML = `
    <div class="candidate-report-header">
      <div class="cand-profile-summary">
        <h3>${app.candidate_name}</h3>
        <div class="cand-profile-meta">
          <span><i class="fa-solid fa-envelope"></i> ${app.candidate_email}</span>
          <span><i class="fa-solid fa-phone"></i> ${app.candidate_phone || '+1 (555) 000-1111'}</span>
          <span><i class="fa-solid fa-calendar"></i> Applied: ${app.applied_date}</span>
        </div>
      </div>
      <div class="cand-decision-actions">
        <button class="btn btn-secondary" onclick="updateApplicationStatus('${app.id}', 'Rejected')">
          <i class="fa-solid fa-user-xmark text-danger"></i> Reject
        </button>
        <button class="btn btn-success" onclick="updateApplicationStatus('${app.id}', 'Shortlisted')">
          <i class="fa-solid fa-user-check"></i> Shortlist
        </button>
      </div>
    </div>

    <div class="score-overview-section" style="margin-top:20px;">
      <div class="score-radial-wrapper" style="width:100px; height:100px;">
        <svg class="progress-ring" width="100" height="100">
          <circle class="progress-ring-bg" stroke="rgba(0,0,0,0.06)" stroke-width="8" fill="transparent" r="42" cx="50" cy="50"/>
          <circle class="progress-ring-bar" stroke="${app.match_score >= 75 ? '#10b981' : (app.match_score >= 50 ? '#f59e0b' : '#f43f5e')}" stroke-width="8" fill="transparent" r="42" cx="50" cy="50" style="stroke-dasharray: ${2 * Math.PI * 42}; stroke-dashoffset: ${2 * Math.PI * 42 * (1 - app.match_score/100)}"/>
        </svg>
        <div class="score-display">
          <span class="score-value" style="font-size:1.4rem;">${app.match_score}%</span>
        </div>
      </div>
      <div class="score-status-summary">
        <h4>AI Relevance Score Breakdown</h4>
        <p>This candidate matched <strong>${app.matchedKeywords.length}</strong> out of <strong>${app.matchedKeywords.length + app.missingKeywords.length}</strong> target keyword qualifiers.</p>
        <p class="text-muted" style="font-size:0.8rem; margin-top:4px;">Application status is currently: <span class="badge ${statusBadge}">${app.status}</span></p>
      </div>
    </div>

    <div class="keywords-analysis-section">
      <h4>Matched vs Missing Qualifications</h4>
      <div class="badge-group-title text-success"><i class="fa-solid fa-circle-check"></i> Matched Keywords (${app.matchedKeywords.length})</div>
      <div class="badge-cloud success-cloud">
        ${app.matchedKeywords.length > 0 ? app.matchedKeywords.map(kw => `<span class="keyword-tag">${kw}</span>`).join('') : '<span class="text-muted">No matching keywords.</span>'}
      </div>

      <div class="badge-group-title text-danger"><i class="fa-solid fa-circle-xmark"></i> Missing Keywords (${app.missingKeywords.length})</div>
      <div class="badge-cloud danger-cloud">
        ${app.missingKeywords.length > 0 ? app.missingKeywords.map(kw => `<span class="keyword-tag">${kw}</span>`).join('') : '<span class="text-muted">No missing keywords! Strong target alignment.</span>'}
      </div>
    </div>

    <div class="resume-highlight-section">
      <h4>Interactive Resume Preview (Matched Terms Highlighted)</h4>
      <div class="highlighted-text-viewer">${highlightedText}</div>
    </div>
  `;

  const modal = document.getElementById("candidate-report-modal");
  modal.classList.add("active");
}

window.updateApplicationStatus = async function(appId, newStatus) {
  try {
    const res = await fetch(`/api/applications/${appId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });

    if (res.ok) {
      document.getElementById("candidate-report-modal").classList.remove("active");
      await loadApplications();
      renderRecruiterView();
    } else {
      const data = await res.json();
      alert("Failed to update: " + data.error);
    }
  } catch (err) {
    alert("Server error updating status: " + err.message);
  }
};

// ==========================================================================
// VIEW RENDERING: AI SCREENER SANDBOX
// ==========================================================================
function renderSandboxView() {
  const jobSelect = document.getElementById("sandbox-job-select");
  jobSelect.innerHTML = "";
  
  state.jobs.forEach(job => {
    const opt = document.createElement("option");
    opt.value = job.id;
    opt.textContent = `${job.title} (${job.company})`;
    jobSelect.appendChild(opt);
  });
}

function initSandboxListeners() {
  document.querySelectorAll("input[name='jd-source']").forEach(radio => {
    radio.onchange = (e) => {
      const selectGroup = document.getElementById("sandbox-job-select-group");
      const customGroup = document.getElementById("sandbox-custom-jd-group");
      
      if (e.target.value === "existing") {
        selectGroup.classList.remove("d-none");
        customGroup.classList.add("d-none");
      } else {
        selectGroup.classList.add("d-none");
        customGroup.classList.remove("d-none");
      }
    };
  });

  const accordionHeader = document.getElementById("toggle-paste-resume");
  const accordionBody = document.getElementById("paste-resume-body");
  if (accordionHeader && accordionBody) {
    accordionHeader.onclick = () => {
      accordionHeader.classList.toggle("open");
      accordionBody.classList.toggle("d-none");
    };
  }

  const dropZone = document.getElementById("sandbox-drop-zone");
  const fileInput = document.getElementById("sandbox-file-input");
  
  if (dropZone && fileInput) {
    dropZone.onclick = () => fileInput.click();
    
    dropZone.ondragover = (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    };

    dropZone.ondragleave = () => {
      dropZone.classList.remove("dragover");
    };

    dropZone.ondrop = (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
      
      if (e.dataTransfer.files.length > 0) {
        handleSandboxFileSelection(e.dataTransfer.files[0]);
      }
    };

    fileInput.onchange = (e) => {
      if (e.target.files.length > 0) {
        handleSandboxFileSelection(e.target.files[0]);
      }
    };
  }

  const btnClearFile = document.getElementById("btn-clear-sandbox-file");
  if (btnClearFile) {
    btnClearFile.onclick = (e) => {
      e.stopPropagation();
      state.sandboxResumeText = "";
      state.sandboxResumeName = "";
      
      document.getElementById("sandbox-file-info").classList.add("d-none");
      fileInput.value = "";
      document.querySelector(".drop-text").style.display = "block";
      document.querySelector(".drop-subtext").style.display = "block";
      document.querySelector(".upload-icon").style.display = "block";
    };
  }

  const btnRun = document.getElementById("btn-run-sandbox-screen");
  if (btnRun) {
    btnRun.onclick = () => {
      let jdText = "";
      let targetKeywords = [];
      
      const jdSource = document.querySelector("input[name='jd-source']:checked").value;
      if (jdSource === "existing") {
        const job = state.jobs.find(j => j.id === document.getElementById("sandbox-job-select").value);
        if (job) {
          jdText = job.requirements + "\n" + job.description;
          targetKeywords = job.keywords;
        }
      } else {
        jdText = document.getElementById("sandbox-custom-jd").value;
        const kwVal = document.getElementById("sandbox-custom-keywords").value;
        targetKeywords = kwVal.split(",").map(k => k.trim()).filter(k => k.length > 0);
      }

      if (!jdText) {
        alert("Please select a job description or write a custom description.");
        return;
      }
      if (targetKeywords.length === 0) {
        alert("Please provide at least one key requirement/keyword to perform matches against.");
        return;
      }

      let resumeContent = state.sandboxResumeText;
      const pastedVal = document.getElementById("sandbox-resume-text").value.trim();
      if (pastedVal) {
        resumeContent = pastedVal;
      }

      if (!resumeContent) {
        alert("Please upload a PDF/TXT resume or paste a candidate resume in the text box.");
        return;
      }

      const analysis = calculateScore(resumeContent, targetKeywords);
      showSandboxResults(analysis, resumeContent);
    };
  }
}

function handleSandboxFileSelection(file) {
  document.querySelector(".drop-text").style.display = "none";
  document.querySelector(".drop-subtext").style.display = "none";
  document.querySelector(".upload-icon").style.display = "none";
  
  const fileInfo = document.getElementById("sandbox-file-info");
  fileInfo.classList.remove("d-none");
  fileInfo.querySelector(".file-name").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Reading ${file.name}...`;

  parseFile(file, (extractedText, filename) => {
    state.sandboxResumeText = extractedText;
    state.sandboxResumeName = filename;
    fileInfo.querySelector(".file-name").textContent = filename;
  });
}

function showSandboxResults(analysis, resumeText) {
  document.getElementById("sandbox-results-placeholder").classList.add("d-none");
  const resultsPane = document.getElementById("sandbox-analysis-results");
  resultsPane.classList.remove("d-none");

  // Animate score text
  let currentVal = 0;
  const targetVal = analysis.score;
  const interval = setInterval(() => {
    if (currentVal >= targetVal) {
      clearInterval(interval);
      document.getElementById("sandbox-score-text").textContent = targetVal + "%";
    } else {
      currentVal++;
      document.getElementById("sandbox-score-text").textContent = currentVal + "%";
    }
  }, 10);

  const circle = document.getElementById("sandbox-score-ring");
  const radius = circle.r.baseVal.value;
  const circumference = 2 * Math.PI * radius;
  circle.style.strokeDasharray = `${circumference} ${circumference}`;
  
  const offset = circumference - (analysis.score / 100) * circumference;
  circle.style.strokeDashoffset = offset;
  
  if (analysis.score >= 75) {
    circle.setAttribute("stroke", "#10b981");
    document.getElementById("sandbox-verdict-title").className = "text-success";
    document.getElementById("sandbox-verdict-title").textContent = "Strong Target Match";
    document.getElementById("sandbox-verdict-desc").textContent = "This resume shows exceptional alignment. The candidate holds a majority of high-value skills requested.";
  } else if (analysis.score >= 50) {
    circle.setAttribute("stroke", "#f59e0b");
    document.getElementById("sandbox-verdict-title").className = "text-warning";
    document.getElementById("sandbox-verdict-title").textContent = "Review Recommended";
    document.getElementById("sandbox-verdict-desc").textContent = "The candidate is missing some core qualifications. Review if alternative experience offsets missing parameters.";
  } else {
    circle.setAttribute("stroke", "#f43f5e");
    document.getElementById("sandbox-verdict-title").className = "text-danger";
    document.getElementById("sandbox-verdict-title").textContent = "Weak Relevance Match";
    document.getElementById("sandbox-verdict-desc").textContent = "Extremely low correspondence with the keyword descriptors. Major training or experience gaps detected.";
  }

  document.getElementById("sandbox-matched-count").textContent = analysis.matched.length;
  const matchedList = document.getElementById("sandbox-matched-badges");
  matchedList.innerHTML = "";
  if (analysis.matched.length > 0) {
    analysis.matched.forEach(kw => {
      matchedList.innerHTML += `<span class="keyword-tag">${kw}</span>`;
    });
  } else {
    matchedList.innerHTML = `<span class="text-muted">No keywords matched.</span>`;
  }

  document.getElementById("sandbox-missing-count").textContent = analysis.missing.length;
  const missingList = document.getElementById("sandbox-missing-badges");
  missingList.innerHTML = "";
  if (analysis.missing.length > 0) {
    analysis.missing.forEach(kw => {
      missingList.innerHTML += `<span class="keyword-tag">${kw}</span>`;
    });
  } else {
    missingList.innerHTML = `<span class="text-muted" style="color:var(--success);">Perfect match! Zero missing keywords.</span>`;
  }

  const highlightedViewer = document.getElementById("sandbox-resume-highlighted-view");
  highlightedViewer.innerHTML = highlightKeywordsHTML(resumeText, analysis.matched);

  const recList = document.getElementById("sandbox-recommendations-list");
  recList.innerHTML = "";
  const recommendations = generateRecommendations(analysis.missing, analysis.score);
  recommendations.forEach(rec => {
    recList.innerHTML += `<li>${rec}</li>`;
  });

  renderChart(analysis.matched, analysis.missing);
}

function renderChart(matched, missing) {
  const ctx = document.getElementById('skillsRadarChart').getContext('2d');
  const categoryScores = analyzeSkillCategories(matched, missing);
  const labels = Object.keys(categoryScores);
  const dataValues = Object.values(categoryScores);

  if (skillsChartInstance) {
    skillsChartInstance.destroy();
  }

  const isDark = document.body.classList.contains("dark-theme");
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.06)";
  const labelColor = isDark ? "#94a3b8" : "#64748b";

  skillsChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        label: 'Skill Match Strength %',
        data: dataValues,
        backgroundColor: [
          'rgba(139, 92, 246, 0.45)', // Purple
          'rgba(8, 145, 178, 0.45)',  // Cyan
          'rgba(16, 185, 129, 0.45)'   // Green
        ],
        borderColor: [
          '#8b5cf6',
          '#0891b2',
          '#10b981'
        ],
        borderWidth: 1.5,
        borderRadius: 8
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: {
          min: 0,
          max: 100,
          grid: { color: gridColor },
          ticks: {
            color: labelColor,
            font: { family: 'Outfit' }
          }
        },
        y: {
          grid: { display: false },
          ticks: {
            color: labelColor,
            font: { family: 'Outfit', weight: 'bold' }
          }
        }
      }
    }
  });
}

// ==========================================================================
// MODAL EVENTS
// ==========================================================================
function initModalListeners() {
  const btnOpenPost = document.getElementById("btn-open-post-job");
  const postModal = document.getElementById("post-job-modal");
  const btnClosePost = document.getElementById("btn-close-post-modal");
  const btnCancelPost = document.getElementById("btn-cancel-post-modal");
  const postForm = document.getElementById("post-job-form");

  if (btnOpenPost && postModal && btnClosePost) {
    btnOpenPost.onclick = () => postModal.classList.add("active");
    btnClosePost.onclick = () => postModal.classList.remove("active");
    btnCancelPost.onclick = () => postModal.classList.remove("active");
    
    postForm.onsubmit = async (e) => {
      e.preventDefault();
      
      const title = document.getElementById("modal-job-title").value;
      const company = document.getElementById("modal-job-company").value;
      const dept = document.getElementById("modal-job-dept").value;
      const location = document.getElementById("modal-job-location").value;
      const type = document.getElementById("modal-job-type").value;
      const salary = document.getElementById("modal-job-salary").value || "Undisclosed";
      const exp = document.getElementById("modal-job-exp").value || "Not specified";
      const desc = document.getElementById("modal-job-desc").value;
      const reqs = document.getElementById("modal-job-reqs").value;
      const kws = document.getElementById("modal-job-keywords").value;

      const keywordsList = kws.split(",").map(k => k.trim()).filter(k => k.length > 0);

      if (keywordsList.length === 0) {
        alert("Please supply at least one keyword for automated screening matches.");
        return;
      }

      try {
        const res = await fetch('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title, company, logo: company.charAt(0).toUpperCase(), location, type,
            department: dept, salary, experience: exp, description: desc, requirements: reqs,
            keywords: keywordsList
          })
        });

        if (res.ok) {
          postForm.reset();
          postModal.classList.remove("active");
          alert("New job vacancy posted successfully!");
          await loadJobs();
          renderRecruiterView();
        } else {
          const data = await res.json();
          alert("Failed to post: " + data.error);
        }
      } catch (err) {
        alert("Server error posting job: " + err.message);
      }
    };
  }

  const reportModal = document.getElementById("candidate-report-modal");
  const btnCloseReport = document.getElementById("btn-close-report-modal");
  if (reportModal && btnCloseReport) {
    btnCloseReport.onclick = () => reportModal.classList.remove("active");
  }

  window.onclick = (e) => {
    if (e.target.classList.contains("modal-overlay")) {
      e.target.classList.remove("active");
    }
  };
}

// ==========================================================================
// INITIALIZATION
// ==========================================================================
window.onload = async () => {
  initModalListeners();
  initSandboxListeners();

  // Attach auth listeners
  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.onsubmit = (e) => {
      e.preventDefault();
      const email = document.getElementById("login-email").value;
      const pass = document.getElementById("login-password").value;
      handleLogin(email, pass);
    };
  }

  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    registerForm.onsubmit = (e) => {
      e.preventDefault();
      const name = document.getElementById("register-name").value;
      const email = document.getElementById("register-email").value;
      const pass = document.getElementById("register-password").value;
      const role = document.querySelector("input[name='register-role']:checked").value;
      handleRegister(name, email, pass, role);
    };
  }

  const logoutBtn = document.getElementById("btn-logout");
  if (logoutBtn) {
    logoutBtn.onclick = () => handleLogout();
  }

  const logoutSidebarBtn = document.getElementById("btn-logout-sidebar");
  if (logoutSidebarBtn) {
    logoutSidebarBtn.onclick = () => handleLogout();
  }

  // Attach navbar triggers
  document.querySelectorAll(".nav-item").forEach(item => {
    item.onclick = () => {
      const target = item.getAttribute("data-target");
      handleNavigation(target);
    };
  });

  const searchInput = document.getElementById("job-search-input");
  if (searchInput) {
    searchInput.oninput = () => {
      if (state.activeTab === "job-seeker-view") {
        renderJobSeekerView();
      }
    };
  }

  const filterDept = document.getElementById("filter-dept");
  const filterType = document.getElementById("filter-type");
  if (filterDept && filterType) {
    filterDept.onchange = () => renderJobSeekerView();
    filterType.onchange = () => renderJobSeekerView();
  }

  const btnTheme = document.getElementById("theme-toggle");
  if (btnTheme) {
    btnTheme.onclick = () => toggleTheme();
  }

  const headerActionBtn = document.getElementById("header-action-btn");
  if (headerActionBtn) {
    headerActionBtn.onclick = () => {
      if (state.currentUser.role === "candidate") {
        handleNavigation("job-seeker-view");
        const trigger = document.getElementById("seeker-upload-trigger");
        if (trigger) {
          trigger.scrollIntoView({ behavior: 'smooth' });
          trigger.style.outline = "2px solid var(--primary)";
          setTimeout(() => trigger.style.outline = "none", 1500);
        }
      } else {
        // Post Job Modal shortcut for Recruiters
        const postModal = document.getElementById("post-job-modal");
        if (postModal) postModal.classList.add("active");
      }
    };
  }

  // Verify session cookie first
  await checkSession();
};
