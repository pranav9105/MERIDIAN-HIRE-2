export type SkillCategory =
  | 'programming_language'
  | 'framework'
  | 'database'
  | 'ai_ml'
  | 'cloud_devops'
  | 'tool'
  | 'methodology';

export interface SkillDefinition {
  canonical: string;
  display: string;
  category: SkillCategory;
  aliases: string[];
}

export const SKILL_TAXONOMY: SkillDefinition[] = [
  // Programming Languages
  { canonical: 'python', display: 'Python', category: 'programming_language', aliases: ['python', 'python3', 'py'] },
  { canonical: 'javascript', display: 'JavaScript', category: 'programming_language', aliases: ['javascript', 'js', 'es6', 'ecmascript'] },
  { canonical: 'typescript', display: 'TypeScript', category: 'programming_language', aliases: ['typescript', 'ts'] },
  { canonical: 'java', display: 'Java', category: 'programming_language', aliases: ['java', 'jdk', 'j2ee'] },
  { canonical: 'cpp', display: 'C++', category: 'programming_language', aliases: ['c++', 'cpp'] },
  { canonical: 'c', display: 'C', category: 'programming_language', aliases: ['c programming', 'ansi c'] },
  { canonical: 'csharp', display: 'C#', category: 'programming_language', aliases: ['c#', 'csharp', '.net c#'] },
  { canonical: 'go', display: 'Go', category: 'programming_language', aliases: ['golang', 'go language'] },
  { canonical: 'rust', display: 'Rust', category: 'programming_language', aliases: ['rust', 'rustlang'] },
  { canonical: 'sql', display: 'SQL', category: 'programming_language', aliases: ['sql', 'pl/sql', 't-sql'] },
  { canonical: 'r', display: 'R', category: 'programming_language', aliases: ['r programming', 'r language', 'rstudio'] },
  { canonical: 'scala', display: 'Scala', category: 'programming_language', aliases: ['scala'] },
  { canonical: 'kotlin', display: 'Kotlin', category: 'programming_language', aliases: ['kotlin'] },
  { canonical: 'swift', display: 'Swift', category: 'programming_language', aliases: ['swift', 'swiftui'] },
  { canonical: 'php', display: 'PHP', category: 'programming_language', aliases: ['php'] },
  { canonical: 'html', display: 'HTML', category: 'programming_language', aliases: ['html', 'html5'] },
  { canonical: 'css', display: 'CSS', category: 'programming_language', aliases: ['css', 'css3', 'scss', 'sass'] },

  // Frameworks & Libraries
  { canonical: 'react', display: 'React', category: 'framework', aliases: ['react', 'react.js', 'reactjs'] },
  { canonical: 'nextjs', display: 'Next.js', category: 'framework', aliases: ['next.js', 'nextjs', 'next js'] },
  { canonical: 'vue', display: 'Vue.js', category: 'framework', aliases: ['vue', 'vue.js', 'vuejs'] },
  { canonical: 'angular', display: 'Angular', category: 'framework', aliases: ['angular', 'angularjs', 'angular 16'] },
  { canonical: 'nodejs', display: 'Node.js', category: 'framework', aliases: ['node.js', 'nodejs', 'node js', 'node'] },
  { canonical: 'express', display: 'Express.js', category: 'framework', aliases: ['express', 'express.js', 'expressjs'] },
  { canonical: 'fastapi', display: 'FastAPI', category: 'framework', aliases: ['fastapi', 'fast api'] },
  { canonical: 'django', display: 'Django', category: 'framework', aliases: ['django', 'drf', 'django rest framework'] },
  { canonical: 'flask', display: 'Flask', category: 'framework', aliases: ['flask'] },
  { canonical: 'spring', display: 'Spring Boot', category: 'framework', aliases: ['spring boot', 'spring', 'spring mvc'] },
  { canonical: 'dotnet', display: '.NET', category: 'framework', aliases: ['.net', 'dotnet', 'asp.net', 'asp.net core'] },
  { canonical: 'tailwindcss', display: 'Tailwind CSS', category: 'framework', aliases: ['tailwind', 'tailwind css', 'tailwindcss'] },
  { canonical: 'graphql', display: 'GraphQL', category: 'framework', aliases: ['graphql', 'apollo graphql'] },
  { canonical: 'rest_api', display: 'REST API', category: 'framework', aliases: ['rest api', 'restful', 'rest apis', 'restful apis'] },
  { canonical: 'sqlalchemy', display: 'SQLAlchemy', category: 'framework', aliases: ['sqlalchemy', 'sql alchemy'] },
  { canonical: 'pandas', display: 'Pandas', category: 'framework', aliases: ['pandas'] },
  { canonical: 'numpy', display: 'NumPy', category: 'framework', aliases: ['numpy'] },
  { canonical: 'redux', display: 'Redux', category: 'framework', aliases: ['redux', 'redux toolkit'] },
  { canonical: 'vite', display: 'Vite', category: 'framework', aliases: ['vite', 'vitejs'] },

  // Databases
  { canonical: 'postgresql', display: 'PostgreSQL', category: 'database', aliases: ['postgresql', 'postgres', 'psql'] },
  { canonical: 'mysql', display: 'MySQL', category: 'database', aliases: ['mysql', 'mariadb'] },
  { canonical: 'mongodb', display: 'MongoDB', category: 'database', aliases: ['mongodb', 'mongo'] },
  { canonical: 'redis', display: 'Redis', category: 'database', aliases: ['redis'] },
  { canonical: 'sqlite', display: 'SQLite', category: 'database', aliases: ['sqlite', 'sqlite3'] },
  { canonical: 'elasticsearch', display: 'Elasticsearch', category: 'database', aliases: ['elasticsearch', 'elastic search', 'opensearch'] },
  { canonical: 'dynamodb', display: 'DynamoDB', category: 'database', aliases: ['dynamodb', 'dynamo db'] },
  { canonical: 'snowflake', display: 'Snowflake', category: 'database', aliases: ['snowflake'] },
  { canonical: 'bigquery', display: 'BigQuery', category: 'database', aliases: ['bigquery', 'big query'] },
  { canonical: 'oracle', display: 'Oracle DB', category: 'database', aliases: ['oracle db', 'oracle database'] },

  // AI / ML / Data Science
  { canonical: 'machine_learning', display: 'Machine Learning', category: 'ai_ml', aliases: ['machine learning', 'ml'] },
  { canonical: 'deep_learning', display: 'Deep Learning', category: 'ai_ml', aliases: ['deep learning', 'dl', 'neural networks'] },
  { canonical: 'nlp', display: 'NLP', category: 'ai_ml', aliases: ['nlp', 'natural language processing'] },
  { canonical: 'pytorch', display: 'PyTorch', category: 'ai_ml', aliases: ['pytorch', 'torch'] },
  { canonical: 'tensorflow', display: 'TensorFlow', category: 'ai_ml', aliases: ['tensorflow', 'tf', 'keras'] },
  { canonical: 'scikit_learn', display: 'Scikit-learn', category: 'ai_ml', aliases: ['scikit-learn', 'sklearn', 'scikit learn'] },
  { canonical: 'spacy', display: 'spaCy', category: 'ai_ml', aliases: ['spacy'] },
  { canonical: 'transformers', display: 'Transformers', category: 'ai_ml', aliases: ['sentence transformers', 'huggingface', 'hugging face', 'bert', 'transformers'] },
  { canonical: 'llm', display: 'LLMs', category: 'ai_ml', aliases: ['llm', 'llms', 'large language models', 'rag', 'langchain'] },
  { canonical: 'computer_vision', display: 'Computer Vision', category: 'ai_ml', aliases: ['computer vision', 'opencv', 'cv'] },
  { canonical: 'data_analysis', display: 'Data Analysis', category: 'ai_ml', aliases: ['data analysis', 'data analytics', 'eda'] },
  { canonical: 'power_bi', display: 'Power BI', category: 'ai_ml', aliases: ['power bi', 'powerbi'] },
  { canonical: 'tableau', display: 'Tableau', category: 'ai_ml', aliases: ['tableau'] },
  { canonical: 'airflow', display: 'Apache Airflow', category: 'ai_ml', aliases: ['airflow', 'apache airflow'] },
  { canonical: 'spark', display: 'Apache Spark', category: 'ai_ml', aliases: ['spark', 'pyspark', 'apache spark'] },
  { canonical: 'mlops', display: 'MLOps', category: 'ai_ml', aliases: ['mlops', 'mlflow', 'kubeflow'] },

  // Cloud & DevOps
  { canonical: 'aws', display: 'AWS', category: 'cloud_devops', aliases: ['aws', 'amazon web services', 'ec2', 's3', 'lambda'] },
  { canonical: 'gcp', display: 'Google Cloud', category: 'cloud_devops', aliases: ['gcp', 'google cloud', 'google cloud platform', 'cloud run'] },
  { canonical: 'azure', display: 'Azure', category: 'cloud_devops', aliases: ['azure', 'microsoft azure'] },
  { canonical: 'docker', display: 'Docker', category: 'cloud_devops', aliases: ['docker', 'containerization', 'containers'] },
  { canonical: 'kubernetes', display: 'Kubernetes', category: 'cloud_devops', aliases: ['kubernetes', 'k8s'] },
  { canonical: 'terraform', display: 'Terraform', category: 'cloud_devops', aliases: ['terraform', 'iac'] },
  { canonical: 'cicd', display: 'CI/CD', category: 'cloud_devops', aliases: ['ci/cd', 'cicd', 'github actions', 'jenkins', 'gitlab ci'] },
  { canonical: 'linux', display: 'Linux', category: 'cloud_devops', aliases: ['linux', 'ubuntu', 'bash', 'shell scripting'] },
  { canonical: 'kafka', display: 'Apache Kafka', category: 'cloud_devops', aliases: ['kafka', 'apache kafka'] },

  // Tools & Methodologies
  { canonical: 'git', display: 'Git', category: 'tool', aliases: ['git', 'github', 'gitlab', 'bitbucket'] },
  { canonical: 'jira', display: 'Jira', category: 'tool', aliases: ['jira', 'confluence'] },
  { canonical: 'figma', display: 'Figma', category: 'tool', aliases: ['figma'] },
  { canonical: 'postman', display: 'Postman', category: 'tool', aliases: ['postman', 'swagger', 'openapi'] },
  { canonical: 'pytest', display: 'Pytest', category: 'tool', aliases: ['pytest', 'unit testing', 'jest', 'playwright', 'cypress'] },
  { canonical: 'agile', display: 'Agile / Scrum', category: 'methodology', aliases: ['agile', 'scrum', 'kanban'] },
  { canonical: 'microservices', display: 'Microservices', category: 'methodology', aliases: ['microservices', 'distributed systems', 'system design'] },
  { canonical: 'security', display: 'Application Security', category: 'methodology', aliases: ['owasp', 'oauth', 'jwt', 'rbac', 'cybersecurity'] },
];

const aliasLookup = new Map<string, SkillDefinition>();
for (const def of SKILL_TAXONOMY) {
  aliasLookup.set(def.canonical, def);
  aliasLookup.set(def.display.toLowerCase(), def);
  for (const alias of def.aliases) {
    aliasLookup.set(alias.toLowerCase(), def);
  }
}

export function normalizeSkill(rawSkill: string): {
  canonical: string;
  display: string;
  category: SkillCategory;
} {
  const cleaned = rawSkill.trim().toLowerCase();
  const hit = aliasLookup.get(cleaned);
  if (hit) {
    return { canonical: hit.canonical, display: hit.display, category: hit.category };
  }
  const canonical = cleaned.replace(/[^a-z0-9+#.]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return {
    canonical: canonical || cleaned,
    display: rawSkill.trim(),
    category: 'tool',
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface ExtractedSkill {
  canonical: string;
  display: string;
  category: SkillCategory;
  count: number;
}

export function extractSkillsFromText(text: string): ExtractedSkill[] {
  const lower = text.toLowerCase();
  const found = new Map<string, ExtractedSkill>();

  for (const def of SKILL_TAXONOMY) {
    let totalCount = 0;
    for (const alias of def.aliases) {
      // Skip 2-char ambiguous tokens unless bounded cleanly
      const escaped = escapeRegex(alias);
      const pattern =
        alias.length <= 2
          ? new RegExp(`(?<![a-z0-9.])${escaped}(?![a-z0-9+#])`, 'gi')
          : new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'gi');

      // Avoid matching generic English "go", "py", "ts", "dl", "cv" loosely unless capitalized or contextual
      if (alias === 'py' || alias === 'cv' || alias === 'dl' || alias === 'tf' || alias === 'ts') {
        const strictPattern = new RegExp(`(?<![a-zA-Z0-9])${escaped.toUpperCase()}(?![a-zA-Z0-9])`, 'g');
        const matches = text.match(strictPattern);
        totalCount += matches ? matches.length : 0;
        continue;
      }

      const matches = lower.match(pattern);
      if (matches) totalCount += matches.length;
    }

    if (totalCount > 0) {
      found.set(def.canonical, {
        canonical: def.canonical,
        display: def.display,
        category: def.category,
        count: totalCount,
      });
    }
  }

  return Array.from(found.values()).sort((a, b) => b.count - a.count || a.display.localeCompare(b.display));
}
