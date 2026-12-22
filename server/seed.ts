import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, uploadsDir, logAudit, notifyUser } from './db.ts';
import { hashPassword } from './security.ts';
import { extractStructuredResume } from './ai/resumeParser.ts';
import { extractSkillsFromText, normalizeSkill } from './ai/skillTaxonomy.ts';
import { runMatchingEngine } from './ai/matchingEngine.ts';

interface SeedCandidate {
  fullName: string;
  email: string;
  headline: string;
  location: string;
  resumeFilename: string;
  resumeText: string;
  appliedDaysAgo: number[];
}

const SAMPLE_JOBS = [
  {
    title: 'Senior Machine Learning Engineer',
    department: 'Applied AI',
    location: 'San Francisco, CA',
    employmentType: 'Full-time',
    vacancies: 2,
    minExperience: 3,
    maxExperience: 8,
    educationRequirement: "Bachelor's or Master's in Computer Science, AI, or related field",
    description: `Design and deploy production NLP and semantic search models powering our enterprise hiring platform.
Build end-to-end training and inference pipelines using Python, PyTorch, Scikit-learn, and Hugging Face Transformers.
Optimize vector retrieval, TF-IDF baselines, and ranking evaluation frameworks for fairness and explainability.
Collaborate with backend engineers to expose low-latency FastAPI microservices backed by PostgreSQL and Docker.
Write automated evaluation suites with Pytest and maintain CI/CD deployment workflows on AWS.
Preferred: experience with spaCy, MLOps, Kubernetes, and Redis caching.`,
    mandatorySkills: ['Python', 'Machine Learning', 'PyTorch', 'NLP', 'Scikit-learn', 'SQL', 'Docker', 'FastAPI'],
    preferredSkills: ['Transformers', 'spaCy', 'Kubernetes', 'AWS', 'Redis', 'MLOps'],
    responsibilities: [
      'Architect and ship production NLP ranking and semantic matching models.',
      'Build reproducible training, evaluation, and bias-monitoring pipelines.',
      'Partner with product engineers to deploy FastAPI inference services.',
      'Establish deterministic model regression tests and explainability standards.',
    ],
    technicalRequirements: [
      '3+ years building applied ML or NLP systems in Python.',
      'Hands-on expertise with PyTorch, Scikit-learn, and transformer embeddings.',
      'Solid understanding of SQL databases, Docker containerization, and REST APIs.',
    ],
  },
  {
    title: 'Full-Stack Software Engineer (React / Node.js)',
    department: 'Product Engineering',
    location: 'New York, NY',
    employmentType: 'Full-time',
    vacancies: 3,
    minExperience: 2,
    maxExperience: 6,
    educationRequirement: "Bachelor's degree in Computer Science or equivalent practical experience",
    description: `Build responsive enterprise SaaS dashboards using React, TypeScript, and Tailwind CSS.
Develop scalable backend REST APIs in Node.js and Express with strong authentication and role-based access control.
Model normalized schemas and optimize analytical queries in PostgreSQL and MySQL.
Maintain automated frontend and API testing pipelines using Jest or Playwright and GitHub Actions CI/CD.
Preferred: familiarity with GraphQL, Redis, Docker, and cloud deployments on GCP or AWS.`,
    mandatorySkills: ['React', 'TypeScript', 'Node.js', 'Express.js', 'PostgreSQL', 'REST API', 'Git', 'Tailwind CSS'],
    preferredSkills: ['Docker', 'Redis', 'GraphQL', 'AWS', 'Next.js'],
    responsibilities: [
      'Implement accessible, high-density enterprise dashboard views in React.',
      'Design secure RESTful endpoints with parameterized SQL queries.',
      'Optimize table pagination, filtering, and analytics query performance.',
      'Collaborate closely with design and data engineering teams.',
    ],
    technicalRequirements: [
      '2+ years shipping production TypeScript applications with React and Node.js.',
      'Strong SQL modeling experience with PostgreSQL or MySQL.',
      'Familiarity with JWT authentication, RBAC, and Git workflows.',
    ],
  },
  {
    title: 'Data Platform Engineer',
    department: 'Data Infrastructure',
    location: 'Remote',
    employmentType: 'Full-time',
    vacancies: 1,
    minExperience: 2,
    maxExperience: 7,
    educationRequirement: "Bachelor's in Computer Science, Data Engineering, or related quantitative field",
    description: `Build reliable ETL and streaming data pipelines with Python, SQL, Apache Airflow, and Apache Spark.
Manage analytics warehouse modeling in Snowflake and BigQuery to support real-time recruitment dashboards.
Implement data quality checks, schema validation, and observability across cloud infrastructure.
Deploy containerized batch workers using Docker and Terraform on AWS or Google Cloud.
Preferred: experience with Apache Kafka, dbt, PostgreSQL, and Linux shell automation.`,
    mandatorySkills: ['Python', 'SQL', 'Apache Airflow', 'Apache Spark', 'AWS', 'Docker', 'PostgreSQL'],
    preferredSkills: ['Snowflake', 'BigQuery', 'Apache Kafka', 'Terraform', 'Linux'],
    responsibilities: [
      'Build resilient batch and streaming ETL pipelines for hiring analytics.',
      'Maintain normalized warehouse tables with strict data quality assertions.',
      'Optimize query cost and latency across cloud storage and compute.',
      'Automate infrastructure provisioning with Terraform and CI/CD.',
    ],
    technicalRequirements: [
      'Strong SQL optimization and Python data engineering fundamentals.',
      'Hands-on orchestration with Apache Airflow and distributed processing in Spark.',
      'Experience running containerized pipelines in AWS or GCP.',
    ],
  },
  {
    title: 'Frontend UI Engineer',
    department: 'Design Systems',
    location: 'Austin, TX',
    employmentType: 'Full-time',
    vacancies: 1,
    minExperience: 1,
    maxExperience: 4,
    educationRequirement: "Bachelor's degree in Computer Science, HCI, or equivalent portfolio",
    description: `Craft clean, fast, accessible interfaces using React, TypeScript, HTML, CSS, and Tailwind CSS.
Translate Figma specifications into modular component libraries and interactive data visualizations.
Ensure WCAG AA contrast compliance, responsive layouts, and smooth micro-interactions across browsers.
Partner with backend developers to consume REST APIs cleanly with proper loading and error states.
Preferred: experience with Vite, Redux, Next.js, and frontend performance profiling.`,
    mandatorySkills: ['React', 'JavaScript', 'TypeScript', 'HTML', 'CSS', 'Tailwind CSS', 'Figma', 'Git'],
    preferredSkills: ['Next.js', 'Vite', 'Redux', 'REST API'],
    responsibilities: [
      'Build reusable UI primitives and data visualization components.',
      'Collaborate with product designers to preserve typographic precision.',
      'Maintain strong accessibility and responsive layout standards.',
    ],
    technicalRequirements: [
      '1+ years developing production React interfaces with modern CSS.',
      'Fluency with TypeScript, component architecture, and Git.',
    ],
  },
];

const SAMPLE_CANDIDATES: SeedCandidate[] = [
  {
    fullName: 'Ananya Kulkarni',
    email: 'ananya.kulkarni@example.com',
    headline: 'Machine Learning & NLP Engineer',
    location: 'San Francisco, CA',
    resumeFilename: 'Ananya_Kulkarni_ML_Resume.txt',
    appliedDaysAgo: [2, 8],
    resumeText: `Ananya Kulkarni
ananya.kulkarni@example.com | (415) 555-0182 | San Francisco, CA

Summary
Machine Learning Engineer with 4.5 years of experience building production NLP, semantic search, and candidate ranking systems using Python, PyTorch, and FastAPI.

Education
Master of Science in Computer Science, Stanford University, 2021
Bachelor of Engineering in Computer Engineering, Pune Institute of Computer Technology, 2019

Work Experience
Senior ML Engineer, Lattice Systems (2022 - Present)
Built hybrid retrieval pipelines combining TF-IDF, BM25, and Sentence Transformers improving top-5 recall by 24%.
Deployed FastAPI inference microservices with Docker, Kubernetes, Redis caching, and AWS SageMaker.
Implemented MLflow experiment tracking and automated Pytest evaluation suites in CI/CD.

ML Engineer, ClearPath AI (2021 - 2022)
Trained entity extraction models with spaCy and Scikit-learn on 1.2M enterprise documents stored in PostgreSQL.

Projects
Explainable Resume Matcher: Built PyTorch and Hugging Face semantic similarity engine with SHAP attribution.
Contract Clause Extractor: Deployed FastAPI NLP pipeline using spaCy and SQLAlchemy for legal document parsing.

Certifications
AWS Certified Machine Learning Specialty
DeepLearning.AI Natural Language Processing Specialization

Achievements
Best Applied NLP Paper Award at Regional Data Science Symposium 2023

Technical Skills
Python, PyTorch, Scikit-learn, NLP, Machine Learning, Deep Learning, spaCy, Transformers, FastAPI, SQL, PostgreSQL, Docker, Kubernetes, AWS, Redis, MLOps, Pytest, CI/CD, Git`,
  },
  {
    fullName: 'Rohan Deshmukh',
    email: 'candidate@meridianhire.io',
    headline: 'Full-Stack Developer & AI Enthusiast',
    location: 'Pune, India',
    resumeFilename: 'Rohan_Deshmukh_FullStack_Resume.txt',
    appliedDaysAgo: [4, 1],
    resumeText: `Rohan Deshmukh
candidate@meridianhire.io | +91 98230 55140 | Pune

Summary
Full-Stack Software Engineer with 3 years of experience developing React, TypeScript, and Node.js SaaS applications alongside Python ML APIs.

Education
Bachelor of Engineering in Computer Science, Pimpri Chinchwad College of Engineering and Research, 2022

Work Experience
Software Engineer, CloudCraft Labs (2022 - Present)
Developed responsive analytics dashboards using React.js, TypeScript, Tailwind CSS, and Vite.
Architected REST API services with Node.js, Express.js, JWT RBAC security, and PostgreSQL.
Containerized backend microservices with Docker and configured GitHub Actions CI/CD pipelines.

Internships
Data Science Intern, InsightWave Analytics (2021 - 2022)
Built Python Scikit-learn classification prototypes and SQL reporting dashboards.

Projects
Intelligent Resume Analyzer: Full-stack React, FastAPI, and MySQL screening tool using TF-IDF and cosine similarity.
Inventory Pulse Dashboard: Real-time TypeScript, Node.js, Redis, and PostgreSQL web platform.

Certifications
Meta Front-End Developer Professional Certificate
SQL and Relational Databases Certification

Technical Skills
JavaScript, TypeScript, React, Next.js, Node.js, Express.js, Python, FastAPI, SQL, PostgreSQL, MySQL, MongoDB, Redis, Tailwind CSS, REST API, Docker, Git, CI/CD, Machine Learning, Scikit-learn, NLP`,
  },
  {
    fullName: 'Maya Lin',
    email: 'maya.lin@example.com',
    headline: 'Senior Frontend & Design Systems Engineer',
    location: 'Austin, TX',
    resumeFilename: 'Maya_Lin_Frontend_Resume.txt',
    appliedDaysAgo: [5, 11],
    resumeText: `Maya Lin
maya.lin@example.com | (512) 555-0149 | Austin, TX

Summary
Frontend Engineer with 3.5 years of experience crafting WCAG-accessible React and TypeScript design systems and high-density analytics interfaces.

Education
Bachelor of Science in Human-Computer Interaction, University of Texas at Austin, 2021

Work Experience
Frontend Engineer, LinearGrid Software (2022 - Present)
Owned shared React 19 component library built with TypeScript, Tailwind CSS, Vite, and Storybook.
Collaborated directly with Figma designers to ship responsive tables, charts, and keyboard-accessible workflows.
Integrated REST API and GraphQL data layers with Redux Toolkit caching.

UI Developer, BrightFrame Studio (2021 - 2022)
Built marketing and SaaS portals in HTML5, CSS3, JavaScript, and Next.js with 99 Lighthouse performance scores.

Projects
Accessible Data Grid Kit: Built zero-dependency React table primitive supporting column sorting and CSV exports.
Design Token Pipeline: Automated Figma token sync into Tailwind CSS configurations via GitHub Actions.

Certifications
W3C Web Accessibility Specialist

Technical Skills
React, TypeScript, JavaScript, HTML, CSS, Tailwind CSS, Next.js, Vite, Redux, GraphQL, REST API, Figma, Git, Agile, CI/CD`,
  },
  {
    fullName: 'David Chen',
    email: 'david.chen@example.com',
    headline: 'Data Engineer & Cloud Architect',
    location: 'Remote',
    resumeFilename: 'David_Chen_Data_Resume.txt',
    appliedDaysAgo: [3, 9],
    resumeText: `David Chen
david.chen@example.com | (206) 555-0194 | Seattle, WA

Summary
Data Platform Engineer with 5 years of experience building scalable Python, Spark, Airflow, and Snowflake pipelines on AWS and Google Cloud.

Education
Master of Science in Data Science, University of Washington, 2020
Bachelor of Science in Applied Mathematics, UC San Diego, 2018

Work Experience
Senior Data Engineer, Northstar FinTech (2021 - Present)
Built streaming ingestion pipelines processing 40M daily events using Apache Kafka, PySpark, and PostgreSQL.
Orchestrated 120+ batch analytics DAGs in Apache Airflow deployed with Docker and Terraform on AWS.
Modeled star-schema warehouses in Snowflake and BigQuery, cutting warehouse compute spend by 31%.

Data Engineer, Harbor Logistics (2020 - 2021)
Developed automated ETL jobs in Python, SQL, and Linux bash scripting with MySQL reporting marts.

Projects
Real-Time Recruitment Telemetry Warehouse: Built Airflow + Spark + Snowflake pipeline with automated data quality checks.
Vector Index Loader: Batch Python service syncing PostgreSQL records into search indexes.

Certifications
Google Cloud Professional Data Engineer
AWS Certified Solutions Architect Associate

Technical Skills
Python, SQL, Apache Airflow, Apache Spark, Apache Kafka, Snowflake, BigQuery, PostgreSQL, MySQL, AWS, Google Cloud, Docker, Terraform, Linux, Git, CI/CD, Data Analysis`,
  },
  {
    fullName: 'Priya Nair',
    email: 'priya.nair@example.com',
    headline: 'Applied Scientist — NLP & Deep Learning',
    location: 'New York, NY',
    resumeFilename: 'Priya_Nair_NLP_Resume.txt',
    appliedDaysAgo: [1],
    resumeText: `Priya Nair
priya.nair@example.com | (646) 555-0123 | New York, NY

Summary
Applied NLP Scientist with 4 years of experience researching and deploying transformer models, PyTorch classifiers, and semantic matching engines.

Education
Master of Science in Machine Learning, Carnegie Mellon University, 2021
Bachelor of Technology in Computer Science, NIT Trichy, 2019

Work Experience
Applied Scientist, Verba AI (2021 - Present)
Fine-tuned Sentence Transformers and BERT models in PyTorch for domain-specific semantic search across 5M resumes.
Built skill taxonomy extraction pipelines with spaCy, regex patterns, and Scikit-learn TF-IDF baselines.
Shipped containerized FastAPI inference APIs on Kubernetes with GPU autoscaling and MLflow monitoring.

Projects
FairRanker Benchmark: Open-source PyTorch library evaluating demographic parity in automated shortlisting scores.
Multilingual Resume Parser: End-to-end NLP extractor achieving 94% F1 on education and skill spans.

Certifications
TensorFlow Developer Certificate

Achievements
Published 2 ACL workshop papers on explainable information retrieval

Technical Skills
Python, PyTorch, TensorFlow, NLP, Machine Learning, Deep Learning, Transformers, spaCy, Scikit-learn, LLMs, FastAPI, SQL, PostgreSQL, Docker, Kubernetes, MLOps, AWS, Git`,
  },
  {
    fullName: 'Marcus Vance',
    email: 'marcus.vance@example.com',
    headline: 'Backend Software Engineer',
    location: 'Chicago, IL',
    resumeFilename: 'Marcus_Vance_Backend_Resume.txt',
    appliedDaysAgo: [6, 12],
    resumeText: `Marcus Vance
marcus.vance@example.com | (312) 555-0167 | Chicago, IL

Summary
Backend Engineer with 4 years of experience building high-throughput REST APIs, distributed systems, and relational database architectures in Python, Java, and Node.js.

Education
Bachelor of Science in Software Engineering, University of Illinois Urbana-Champaign, 2020

Work Experience
Backend Engineer, Meridian Pay (2022 - Present)
Designed Node.js, Express.js, and TypeScript payment reconciliation microservices backed by PostgreSQL and Redis.
Maintained Spring Boot legacy services and migrated batch SQL reporting jobs to Dockerized containers on AWS.
Enforced JWT authentication, role-based access control, and OWASP security best practices.

Software Developer, Orbit Systems (2020 - 2022)
Built Python Django and Flask REST APIs with MySQL and MongoDB storage layers.

Projects
High-Throughput Webhook Queue: Distributed Node.js + Redis + PostgreSQL delivery worker with retry policies.
Schema Migration CLI: Automated SQL diff validator written in TypeScript and Python.

Technical Skills
Java, Python, JavaScript, TypeScript, Node.js, Express.js, Django, Flask, Spring Boot, SQL, PostgreSQL, MySQL, MongoDB, Redis, REST API, Microservices, Docker, AWS, Git, Application Security`,
  },
  {
    fullName: 'Elena Rostova',
    email: 'elena.rostova@example.com',
    headline: 'Junior Data Analyst & Python Developer',
    location: 'Boston, MA',
    resumeFilename: 'Elena_Rostova_Data_Resume.txt',
    appliedDaysAgo: [7, 13],
    resumeText: `Elena Rostova
elena.rostova@example.com | (617) 555-0118 | Boston, MA

Summary
Detail-oriented Data Analyst with 1.5 years of experience turning operational datasets into actionable dashboards with Python, SQL, Pandas, and Tableau.

Education
Bachelor of Science in Statistics, Boston University, 2023

Work Experience
Data Analyst, Beacon Health Analytics (2023 - Present)
Wrote complex PostgreSQL and MySQL analytical queries and automated weekly reporting scripts in Python and Pandas.
Built executive Power BI and Tableau dashboards tracking conversion funnels and cohort retention.

Internships
Analytics Intern, HarborRetail (2022 - 2023)
Performed exploratory data analysis using Scikit-learn and NumPy.

Projects
Hiring Funnel Forecasting: Built regression baseline predicting time-to-fill across departments using Python and Scikit-learn.
ETL Validation Scripts: Automated CSV ingestion and schema verification using Python and SQLite.

Certifications
Google Data Analytics Professional Certificate

Technical Skills
Python, SQL, Pandas, NumPy, Data Analysis, Scikit-learn, Machine Learning, PostgreSQL, MySQL, SQLite, Power BI, Tableau, Git`,
  },
  {
    fullName: 'Lucas Sterling',
    email: 'lucas.sterling@example.com',
    headline: 'Graduate Software Engineer',
    location: 'San Francisco, CA',
    resumeFilename: 'Lucas_Sterling_SWE_Resume.txt',
    appliedDaysAgo: [10],
    resumeText: `Lucas Sterling
lucas.sterling@example.com | (415) 555-0175 | San Francisco, CA

Summary
Computer Science graduate focused on web development with React, JavaScript, Node.js, and MongoDB.

Education
Bachelor of Science in Computer Science, San Jose State University, 2025

Internships
Frontend Engineering Intern, PulseWeb (Summer 2024)
Created reusable React components using Tailwind CSS and connected them to REST API endpoints.

Projects
Campus Event Tracker: Built full-stack React, Express.js, and MongoDB web app with Git version control.
Study Notes Search: Implemented basic keyword search index in JavaScript and HTML/CSS.

Technical Skills
JavaScript, React, HTML, CSS, Tailwind CSS, Node.js, Express.js, MongoDB, Git, REST API`,
  },
];

export async function seedDatabaseIfEmpty(): Promise<void> {
  const userCountRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (userCountRow.count > 0) return;

  console.log('Seeding Meridian Hire database with real parsed resumes and computed match scores...');

  // Default platform settings
  const defaultSettings = {
    defaultWeights: { skills: 40, experience: 25, projects: 20, education: 10, preferred: 5 },
    thresholdHigh: 75,
    thresholdModerate: 55,
    enableSemanticEmbeddings: true,
    maxUploadSizeMb: 10,
    allowedExtensions: ['pdf', 'docx', 'txt'],
    blindScreeningMode: false,
    requireHumanApproval: true,
  };
  db.prepare('INSERT INTO platform_settings (setting_key, setting_value) VALUES (?, ?)').run(
    'matching_config',
    JSON.stringify(defaultSettings),
  );

  // 1. Seed Users (Admin, Recruiter, Candidate)
  const adminHash = hashPassword('Admin@1234');
  const recruiterHash = hashPassword('Recruiter@1234');
  const candidateHash = hashPassword('Candidate@1234');

  const adminUser = db
    .prepare('INSERT INTO users (email, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run('admin@meridianhire.io', adminHash, 'Claire Donovan', 'admin');
  const adminUserId = Number(adminUser.lastInsertRowid);

  const recUser = db
    .prepare('INSERT INTO users (email, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run('recruiter@meridianhire.io', recruiterHash, 'Sarah Jenkins', 'recruiter');
  const recruiterUserId = Number(recUser.lastInsertRowid);

  const recruiterRow = db
    .prepare('INSERT INTO recruiters (user_id, department, title, company_name) VALUES (?, ?, ?, ?)')
    .run(recruiterUserId, 'Talent Acquisition', 'Senior Technical Recruiter', 'Meridian Technologies');
  const recruiterId = Number(recruiterRow.lastInsertRowid);

  const candLoginUser = db
    .prepare('INSERT INTO users (email, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run('candidate@meridianhire.io', candidateHash, 'Rohan Deshmukh', 'candidate');
  const candLoginUserId = Number(candLoginUser.lastInsertRowid);

  // 2. Seed Jobs + Requirements + Job Skills
  const jobIds: number[] = [];
  for (const job of SAMPLE_JOBS) {
    const res = db
      .prepare(
        `INSERT INTO jobs (
          recruiter_id, title, department, location, employment_type, vacancies,
          min_experience, max_experience, education_requirement, description, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
      )
      .run(
        recruiterId,
        job.title,
        job.department,
        job.location,
        job.employmentType,
        job.vacancies,
        job.minExperience,
        job.maxExperience,
        job.educationRequirement,
        job.description,
      );
    const jobId = Number(res.lastInsertRowid);
    jobIds.push(jobId);

    for (const skill of job.mandatorySkills) {
      const norm = normalizeSkill(skill);
      db.prepare(
        'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 1)',
      ).run(jobId, norm.display, norm.canonical);
      db.prepare(
        'INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)',
      ).run(jobId, 'mandatory', norm.display);
    }
    for (const skill of job.preferredSkills) {
      const norm = normalizeSkill(skill);
      db.prepare(
        'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 0)',
      ).run(jobId, norm.display, norm.canonical);
      db.prepare(
        'INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)',
      ).run(jobId, 'preferred', norm.display);
    }
    for (const r of job.responsibilities) {
      db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
        jobId,
        'responsibility',
        r,
      );
    }
    for (const t of job.technicalRequirements) {
      db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
        jobId,
        'technical',
        t,
      );
    }
    db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
      jobId,
      'education',
      job.educationRequirement,
    );
  }

  // 3. Seed Candidates, Resumes (real files on disk), Extracted Data & Skills
  const seededCandidates: Array<{
    candidateId: number;
    resumeId: number;
    fullName: string;
    rawText: string;
    structured: ReturnType<typeof extractStructuredResume>;
    appliedDaysAgo: number[];
  }> = [];

  for (const cand of SAMPLE_CANDIDATES) {
    const structured = extractStructuredResume(cand.resumeText, cand.resumeFilename);
    const linkedUserId = cand.email === 'candidate@meridianhire.io' ? candLoginUserId : null;

    const cRes = db
      .prepare(
        `INSERT INTO candidates (
          user_id, full_name, email, phone, headline, location, years_experience,
          education_summary, college, summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        linkedUserId,
        cand.fullName,
        cand.email,
        structured.phone,
        cand.headline,
        cand.location,
        structured.experienceYears,
        structured.education.join(', ') || 'Unavailable',
        structured.college,
        structured.summary,
      );
    const candidateId = Number(cRes.lastInsertRowid);

    const storedFilename = `${crypto.randomUUID()}_${cand.resumeFilename}`;
    const fullPath = path.join(uploadsDir, storedFilename);
    fs.writeFileSync(fullPath, cand.resumeText, 'utf8');
    const hash = crypto.createHash('sha256').update(cand.resumeText).digest('hex');

    const rRes = db
      .prepare(
        `INSERT INTO resumes (
          candidate_id, uploaded_by_user_id, original_filename, stored_filename,
          mime_type, file_size_bytes, sha256_hash, parse_status, parse_method, parse_notes
        ) VALUES (?, ?, ?, ?, 'text/plain', ?, ?, 'parsed', 'utf8_text', 'Seeded sample resume parsed cleanly.')`,
      )
      .run(
        candidateId,
        linkedUserId ?? recruiterUserId,
        cand.resumeFilename,
        storedFilename,
        Buffer.byteLength(cand.resumeText, 'utf8'),
        hash,
      );
    const resumeId = Number(rRes.lastInsertRowid);

    db.prepare(
      'INSERT INTO extracted_resume_data (resume_id, raw_text, structured_json) VALUES (?, ?, ?)',
    ).run(resumeId, cand.resumeText, JSON.stringify(structured));

    const skills = extractSkillsFromText(cand.resumeText);
    for (const s of skills) {
      db.prepare(
        'INSERT OR IGNORE INTO candidate_skills (candidate_id, skill_name, canonical_name, skill_category) VALUES (?, ?, ?, ?)',
      ).run(candidateId, s.display, s.canonical, s.category);
    }

    seededCandidates.push({
      candidateId,
      resumeId,
      fullName: cand.fullName,
      rawText: cand.resumeText,
      structured,
      appliedDaysAgo: cand.appliedDaysAgo,
    });
  }

  // 4. Create realistic Applications across all 4 Jobs
  const jobApplicationsMap: Record<number, number[]> = {
    [jobIds[0]]: [0, 4, 1, 3, 6], // Senior ML Engineer
    [jobIds[1]]: [1, 5, 2, 7, 0], // Full-Stack Engineer
    [jobIds[2]]: [3, 6, 0, 5],    // Data Platform Engineer
    [jobIds[3]]: [2, 1, 7, 6],    // Frontend UI Engineer
  };

  const appIdsByJobAndCand = new Map<string, number>();
  for (const [jobIdStr, candIndices] of Object.entries(jobApplicationsMap)) {
    const jobId = Number(jobIdStr);
    candIndices.forEach((cIdx, pos) => {
      const c = seededCandidates[cIdx];
      const daysAgo = c.appliedDaysAgo[0] + pos * 2;
      const appRes = db
        .prepare(
          `INSERT INTO applications (job_id, candidate_id, resume_id, status, applied_at)
           VALUES (?, ?, ?, 'pending', datetime('now', ?))`,
        )
        .run(jobId, c.candidateId, c.resumeId, `-${daysAgo} days`);
      appIdsByJobAndCand.set(`${jobId}:${c.candidateId}`, Number(appRes.lastInsertRowid));
    });
  }

  // 5. Run real Matching Engine (deterministic TF-IDF + skill graph at boot so boot is instant)
  for (let i = 0; i < jobIds.length; i++) {
    const jobId = jobIds[i];
    const job = SAMPLE_JOBS[i];
    const applicants = jobApplicationsMap[jobId].map((cIdx) => seededCandidates[cIdx]);

    const results = await runMatchingEngine(
      {
        id: jobId,
        title: job.title,
        description: job.description,
        minExperience: job.minExperience,
        maxExperience: job.maxExperience,
        educationRequirement: job.educationRequirement,
        mandatorySkills: job.mandatorySkills,
        preferredSkills: job.preferredSkills,
        weights: defaultSettings.defaultWeights,
        thresholdHigh: defaultSettings.thresholdHigh,
        thresholdModerate: defaultSettings.thresholdModerate,
      },
      applicants.map((c) => ({
        candidateId: c.candidateId,
        resumeId: c.resumeId,
        fullName: c.fullName,
        rawText: c.rawText,
        structured: c.structured,
      })),
      false, // Fast deterministic seed; recruiters can trigger live Gemini semantic embeddings from UI
    );

    for (const r of results) {
      db.prepare(
        `INSERT INTO matching_results (
          job_id, candidate_id, resume_id, overall_score, skills_score, experience_score,
          projects_score, education_score, preferred_score, tfidf_similarity, semantic_similarity,
          matching_method, category, explanation_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        jobId,
        r.candidateId,
        r.resumeId,
        r.overallScore,
        r.skillsScore,
        r.experienceScore,
        r.projectsScore,
        r.educationScore,
        r.preferredScore,
        r.tfidfSimilarity,
        r.semanticSimilarity,
        r.matchingMethod,
        r.category,
        JSON.stringify(r.explanation),
      );
    }

    // Shortlist top 2 candidates per job and schedule realistic interviews
    const topTwo = results.slice(0, 2);
    topTwo.forEach((m, rankIdx) => {
      const appId = appIdsByJobAndCand.get(`${jobId}:${m.candidateId}`) || null;
      db.prepare(
        `INSERT OR IGNORE INTO shortlists (job_id, candidate_id, application_id, added_by_user_id, category, status, notes)
         VALUES (?, ?, ?, ?, ?, 'shortlisted', ?)`,
      ).run(
        jobId,
        m.candidateId,
        appId,
        recruiterUserId,
        m.category,
        `Strong alignment across mandatory skills (${m.explanation.matchingSkills.slice(0, 4).join(', ')}).`,
      );
      if (appId) {
        db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(
          rankIdx === 0 ? 'interview' : 'shortlisted',
          appId,
        );
        if (rankIdx === 0) {
          db.prepare(
            `INSERT INTO interviews (application_id, job_id, candidate_id, interviewer_user_id, scheduled_at, duration_minutes, interview_type, location_or_link, status, notes)
             VALUES (?, ?, ?, ?, datetime('now', ?), 60, 'Technical', 'Google Meet (Calendar Invite)', 'scheduled', 'Focus on system design and core project depth.')`,
          ).run(appId, jobId, m.candidateId, recruiterUserId, `+${i + 2} days`);
          db.prepare(
            'INSERT INTO recruiter_feedback (application_id, author_user_id, rating, comment) VALUES (?, ?, 5, ?)',
          ).run(
            appId,
            recruiterUserId,
            'Clear technical ownership in recent projects. Recommended for technical panel.',
          );
        }
      }
    });
  }

  // Notifications & Audit Logs
  notifyUser(
    recruiterUserId,
    'Initial matching completed',
    'Computed deterministic TF-IDF and skill taxonomy scores for all 4 open roles.',
  );
  notifyUser(
    candLoginUserId,
    'Application update',
    'Your profile for Full-Stack Software Engineer has been shortlisted for recruiter review.',
  );
  logAudit(adminUserId, 'SYSTEM_SEED', 'platform', null, 'Initialized database with 4 jobs and 8 parsed candidate resumes.');
}
