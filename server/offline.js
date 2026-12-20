// Basic mode: keyword extraction and template notes, used when no AI is set up.
const SKILLS = {
  Java: 'JVM vs JDK, collections (HashMap internals), exceptions, multithreading basics, String immutability',
  Python: 'Lists vs tuples, dicts, generators, decorators, shallow vs deep copy',
  'C++': 'Pointers and references, STL containers, virtual functions, memory management',
  JavaScript: 'Closures, hoisting, promises and async/await, the event loop, == vs ===',
  TypeScript: 'Types vs interfaces, generics, union types, type narrowing',
  React: 'Components, props vs state, hooks (useState, useEffect), keys, re-rendering',
  'Node.js': 'Event loop, non-blocking I/O, Express middleware, error handling',
  SQL: 'Joins, GROUP BY vs HAVING, indexes, normalisation, second-highest salary queries',
  MongoDB: 'Documents vs tables, indexing, aggregation pipeline, when to use NoSQL',
  'Spring Boot': 'Dependency injection, annotations, REST controllers, JPA basics',
  HTML: 'Semantic tags, forms, accessibility basics',
  CSS: 'Box model, flexbox, grid, specificity, responsive design',
  Git: 'Merge vs rebase, resolving conflicts, branching, reset vs revert',
  Docker: 'Image vs container, Dockerfile, volumes, ports',
  AWS: 'EC2, S3, IAM, RDS, and why you chose them',
  'Machine Learning': 'Overfitting, train/test split, precision vs recall, bias-variance',
  PostgreSQL: 'Indexes, transactions and isolation levels, EXPLAIN, constraints',
  SQLite: 'When it fits, file-based storage, locking, limits compared with a server database',
  FastAPI: 'Path operations, Pydantic validation, dependency injection, async endpoints',
  'REST APIs': 'HTTP methods, status codes, validation, authentication, versioning',
  RAG: 'Chunking, embeddings, retrieval, showing sources, measuring quality',
  LangChain: 'Chains, tools, retrievers, when plain code is simpler',
  'LLM evals': 'Test sets, scoring, regressions, what your numbers do and do not show',
  'Tool calling': 'Function schemas, validating arguments, handling failures and made-up values',
  'Prompt engineering': 'Clear instructions, examples, structured output, testing changes',
  'System design': 'Requirements, data model, caching, queues, scaling and trade-offs',
  'GitHub Actions': 'Workflows, jobs, caching, running tests on every change',
  Linux: 'Processes, permissions, logs, common shell commands',
  pytest: 'Fixtures, parametrize, mocking, what you chose to test',
};
const FUNDAMENTALS = {
  'Data structures and algorithms': 'Arrays and strings, hashing, two pointers, linked lists, stacks, trees, time complexity',
  'OOP concepts': 'Encapsulation, inheritance, polymorphism, abstraction, one example of each',
  DBMS: 'Keys, normalisation, transactions, ACID, indexing',
  'Operating systems': 'Process vs thread, deadlock, scheduling, paging',
  'Computer networks': 'OSI layers, TCP vs UDP, HTTP methods and status codes, DNS',
};
const PROJECT_QUESTIONS = [
  'What problem does it solve, and for whom?',
  'Which parts did you build yourself?',
  'Why did you choose this tech stack?',
  'What was the hardest bug or decision, and how did you handle it?',
];
const HEADINGS = {
  project: /^(academic |personal |key )?projects?\b/i,
  experience: /^(work |professional )?(experience|internships?)\b/i,
  other: /^(technical )?skills?\b|^education\b|^certifications?\b|^achievements?\b|^summary\b|^extra/i,
};
// Other spellings that count as the same skill.
const ALIASES = { 'REST APIs': ['REST API'], 'LLM evals': ['evals'], 'Machine Learning': ['ML'], 'Tool calling': ['function calling'] };
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DATES = new RegExp(`\\s*[,(]?\\s*(?:\\b${MONTH}\\s+)?\\b(?:19|20)\\d\\d\\s*(?:to|-|–|—)\\s*(?:present|now|(?:\\b${MONTH}\\s+)?(?:19|20)\\d\\d).*$`, 'i');

const count = (text, skill) => [skill, ...(ALIASES[skill] ?? [])].reduce((n, word) => {
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return n + (text.match(new RegExp(`(?<![a-z0-9+])${esc}(?![a-z0-9+])`, 'gi'))?.length ?? 0);
}, 0);
const has = (text, skill) => count(text, skill) > 0;

// "Name: what it does | Python, SQL   May 2026 to Aug 2026" becomes a short title.
const titleOf = (line, section) => {
  const head = line.split('|')[0].replace(DATES, '').replace(/\([^)]*\)?/g, '').split(/ [-–—] /)[0];
  return (section === 'project' ? head.split(':')[0] : head).replace(/\s+/g, ' ').trim().slice(0, 80);
};

// A title is a non-bullet line that is neither wrapped bullet text nor the role line under a title.
function sectionItems(resume, wanted) {
  const items = new Map();
  let current = null;
  let section = null, inBullet = false, afterTitle = false, previous = '';
  for (const raw of resume.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = Object.keys(HEADINGS).find((k) => line.length < 40 && HEADINGS[k].test(line));
    if (head) {
      section = head; inBullet = false; afterTitle = false; current = null;
    } else if (section === wanted) {
      const marked = /^[•\-*▪●◦–]/.test(line);
      const wrapped = inBullet && (/^[a-z(]/.test(line) || (previous.length >= 70 && !/[.!?]$/.test(previous)));
      if (marked || wrapped || /^\s{2,}/.test(raw) || (line.endsWith('.') && !line.includes('|'))) {
        const text = line.replace(/^[•\-*▪●◦–]\s*/, '');
        if (current && wrapped && !marked && current.length) current[current.length - 1] += ` ${text}`;
        else current?.push(text);
        inBullet = true; afterTitle = false;
      } else if (!afterTitle) {
        const title = titleOf(line, section);
        current = items.get(title) ?? [];
        if (title.length > 2) items.set(title, current);
        inBullet = false; afterTitle = true;
      } else {
        afterTitle = false;
      }
    }
    previous = line;
  }
  return [...items].slice(0, 4).map(([name, bullets]) => ({ name, bullets: bullets.slice(0, 6) }));
}

export function offlineExtract(resume, jd) {
  const topics = [{ name: 'Tell me about yourself', category: 'intro', blocks: 1, questions: [] }];
  for (const { name, bullets } of sectionItems(resume, 'project')) {
    topics.push({ name: `Project: ${name}`, category: 'project', blocks: 2, questions: PROJECT_QUESTIONS, bullets });
  }
  for (const { name, bullets } of sectionItems(resume, 'experience')) {
    topics.push({ name: `Experience: ${name}`, category: 'experience', blocks: 2, questions: PROJECT_QUESTIONS, bullets });
  }
  // Skills asked for in the job or used most in the resume come first.
  const skills = Object.keys(SKILLS)
    .map((name) => ({ name, score: count(resume, name) + (has(jd, name) ? 100 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  for (const { name } of skills) topics.push({ name, category: 'skill', blocks: 2, questions: [] });
  for (const name of Object.keys(FUNDAMENTALS)) {
    topics.push({ name, category: 'fundamentals', blocks: name.startsWith('Data') ? 3 : 1, questions: [] });
  }
  topics.push({ name: 'HR questions', category: 'hr', blocks: 1, questions: [] });
  return topics.map((t) => ({
    ...t,
    inJD: Boolean(jd) && (has(jd, t.name) || (t.name.startsWith('Data ') && /data structure|algorithm|dsa/i.test(jd))),
    onResume: has(resume, t.name.replace(/^(Project|Experience): /, '')),
  }));
}

// Likely follow-up questions for each skill and subject.
const FOLLOW_UPS = {
  Java: ['How does a HashMap work inside?', 'What is the difference between an interface and an abstract class?', 'How do you make code thread safe?'],
  Python: ['What is the difference between a list and a tuple?', 'What does a decorator do? Give an example.', 'What is the GIL and when does it matter?'],
  'C++': ['What is a virtual function?', 'How do a pointer and a reference differ?', 'When would you use a map instead of an unordered_map?'],
  JavaScript: ['What is a closure?', 'In what order do promises and setTimeout callbacks run?', 'What is the difference between == and ===?'],
  SQL: ['Write a query for the second highest salary.', 'WHERE or HAVING: when do you use each?', 'When does an index not help?'],
  React: ['Why does a list need keys?', 'When does a component render again?', 'What is useEffect for, and when should you avoid it?'],
  'Spring Boot': ['What is dependency injection?', 'How do you validate a request?', 'What happens when a request reaches a controller?'],
  PostgreSQL: ['How do you find why a query is slow?', 'What are isolation levels?', 'Why PostgreSQL over another database?'],
  FastAPI: ['What does Pydantic do for you?', 'When should an endpoint be async?', 'How do you handle errors?'],
  'REST APIs': ['PUT or PATCH: what is the difference?', 'Which status code do you return for bad input?', 'How do you secure an endpoint?'],
  RAG: ['How did you split documents into chunks?', 'How do you know the retrieved text is relevant?', 'What happens when nothing relevant is found?'],
  Docker: ['Image and container: what is the difference?', 'How do you make an image smaller?', 'How does data survive a restart?'],
  Git: ['Merge or rebase: when do you use each?', 'How do you resolve a conflict?', 'How do you undo a pushed commit?'],
  'System design': ['How would your project handle 100 times the users?', 'Where would you add a cache?', 'What fails first, and how would you know?'],
  'Data structures and algorithms': ['What is the time complexity, and can you do better?', 'When do you use a hash map?', 'Explain two pointers with an example.'],
  'OOP concepts': ['Give an example of polymorphism from your code.', 'Composition or inheritance: which and why?', 'What problem does encapsulation solve?'],
  DBMS: ['What is normalisation, and when would you skip it?', 'Explain ACID with an example.', 'What is a deadlock in a database?'],
  'Operating systems': ['Process and thread: what is the difference?', 'What causes a deadlock?', 'What is paging?'],
  'Computer networks': ['What happens when you open a web address?', 'TCP or UDP: when do you use each?', 'How does HTTPS protect data?'],
};

const short = (text, max = 160) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text);

export function offlineExplain(topic) {
  const answers = (topic.answers ?? []).map((a, i) => (a ? `${topic.questions[i]}\n${a}` : null)).filter(Boolean);
  if (topic.category === 'intro') {
    return {
      keyPoints: ['Name, degree and year', 'Two strongest skills', 'One project and its result', 'Why this role'],
      sampleAnswer: 'I am ___, a ___ graduate. I work mainly with ___ and ___. I built ___, which ___. I want this role because ___.',
      followUps: ['Why should we hire you?', 'Walk me through your resume.'],
    };
  }
  if (topic.category === 'project' || topic.category === 'experience') {
    const bullets = topic.bullets ?? [];
    return {
      // Revise what you claimed, then expect to be questioned on each line of it.
      keyPoints: bullets.length ? bullets.map((b) => short(b, 220)) : ['Problem and user', 'Your own contribution', 'Tech choices and why', 'Hardest part and the result'],
      sampleAnswer: answers.length ? answers.join('\n\n') : 'Explain it aloud in this order: the problem, what you built, the hardest part, and the result.',
      followUps: [
        ...bullets.slice(0, 4).map((b) => `Your resume says "${short(b.split(/(?<=[.!?])\s/)[0], 120)}" How did you do it, and how did you check that it worked?`),
        'How would you scale it?', 'What would you change now?',
      ],
    };
  }
  if (topic.category === 'hr') {
    return {
      keyPoints: ['Strengths and one real weakness', 'A team conflict story', 'Why this company'],
      sampleAnswer: 'Use situation, task, action, result. Keep each story under two minutes.',
      followUps: ['Where do you see yourself in five years?', 'Do you have questions for us?'],
    };
  }
  const note = SKILLS[topic.name] ?? FUNDAMENTALS[topic.name];
  return {
    keyPoints: note ? note.split(/,\s*(?![^()]*\))/) : [`Core ideas of ${topic.name}`, 'One example from your work', 'Common questions'],
    sampleAnswer: `Explain ${topic.name} in your own words, then give one place you used it.`,
    followUps: FOLLOW_UPS[topic.name] ?? [`Where did you use ${topic.name}?`, `What is difficult about ${topic.name}?`],
  };
}

// A short study page from the saved notes, for when there is no AI.
export function offlineStudy(topic) {
  const notes = topic.notes ?? offlineExplain(topic);
  return {
    basic: true,
    overview: `These are the points to revise for ${topic.name}.`, whyAsked: '',
    sections: notes.keyPoints.map((title) => ({ title, explanation: 'Read about this, then explain it aloud in your own words.', points: [], code: '', tip: '' })),
    tools: [],
    questions: notes.followUps.map((question) => ({ question, answer: notes.sampleAnswer, level: 'medium' })),
    deeper: [],
  };
}
