// Hand-picked pages, so links never come from the AI (which can make them up).
const LINKS = {
  python: ['Official Python tutorial', 'https://docs.python.org/3/tutorial/'],
  java: ['Learn Java (official)', 'https://dev.java/learn/'],
  javascript: ['MDN JavaScript guide', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide'],
  typescript: ['TypeScript docs', 'https://www.typescriptlang.org/docs/'],
  html: ['MDN HTML', 'https://developer.mozilla.org/en-US/docs/Web/HTML'],
  css: ['MDN CSS', 'https://developer.mozilla.org/en-US/docs/Web/CSS'],
  'c++': ['Learn C++', 'https://www.learncpp.com/'],
  go: ['Learn Go (official)', 'https://go.dev/learn/'],
  sql: ['SQLBolt: practise SQL in the browser', 'https://sqlbolt.com/'],
  react: ['React docs: Learn', 'https://react.dev/learn'],
  'node.js': ['Node.js: Learn', 'https://nodejs.org/en/learn'],
  'spring boot': ['Spring Boot docs', 'https://docs.spring.io/spring-boot/index.html'],
  fastapi: ['FastAPI tutorial', 'https://fastapi.tiangolo.com/tutorial/'],
  django: ['Django docs', 'https://docs.djangoproject.com/en/stable/'],
  flask: ['Flask docs', 'https://flask.palletsprojects.com/'],
  postgresql: ['PostgreSQL tutorial', 'https://www.postgresql.org/docs/current/tutorial.html'],
  sqlite: ['SQLite docs', 'https://www.sqlite.org/docs.html'],
  mongodb: ['MongoDB manual', 'https://www.mongodb.com/docs/manual/'],
  redis: ['Redis docs', 'https://redis.io/docs/latest/'],
  docker: ['Docker: Get started', 'https://docs.docker.com/get-started/'],
  kubernetes: ['Kubernetes docs', 'https://kubernetes.io/docs/home/'],
  aws: ['AWS docs', 'https://docs.aws.amazon.com/'],
  git: ['Pro Git (free book)', 'https://git-scm.com/book/en/v2'],
  'github actions': ['GitHub Actions docs', 'https://docs.github.com/en/actions'],
  pytest: ['pytest docs', 'https://docs.pytest.org/en/stable/'],
  chromadb: ['Chroma docs', 'https://docs.trychroma.com/'],
  ollama: ['Ollama docs', 'https://docs.ollama.com/'],
  'gemini api': ['Gemini API docs', 'https://ai.google.dev/gemini-api/docs'],
  langchain: ['LangChain docs', 'https://docs.langchain.com/'],
  'prompt engineering': ['Prompt Engineering Guide', 'https://www.promptingguide.ai/'],
  'rest apis': ['REST API tutorial', 'https://restfulapi.net/'],
  numpy: ['NumPy docs', 'https://numpy.org/doc/stable/'],
  pandas: ['pandas docs', 'https://pandas.pydata.org/docs/'],
  'scikit-learn': ['scikit-learn docs', 'https://scikit-learn.org/stable/'],
  'system design': ['System Design Primer', 'https://github.com/donnemartin/system-design-primer'],
  'data structures': ['NeetCode roadmap', 'https://neetcode.io/roadmap'],
  'object-oriented': ['Refactoring Guru: design patterns', 'https://refactoring.guru/'],
  oop: ['Refactoring Guru: design patterns', 'https://refactoring.guru/'],
  'operating systems': ['OSTEP (free OS book)', 'https://pages.cs.wisc.edu/~remzi/OSTEP/'],
};

export function resourcesFor(topic) {
  const name = topic.name.replace(/^(Project|Experience): /, '');
  const words = ` ${name.toLowerCase().replace(/[(),&/]/g, ' ').replace(/\s+/g, ' ')} `;
  const own = ['project', 'experience', 'intro', 'hr'].includes(topic.category);
  const picked = own ? [] : Object.entries(LINKS).filter(([key]) => words.includes(` ${key} `))
    .map(([, [title, url]]) => ({ title, url }));
  const query = {
    project: 'how to explain a project in a software interview', experience: 'how to explain internship experience in an interview',
    intro: 'tell me about yourself software engineer fresher', hr: 'HR interview questions for freshers',
  }[topic.category] ?? `${name} interview questions`;
  const q = encodeURIComponent(query);
  return [
    ...picked.slice(0, 3),
    { title: 'Video explanations on YouTube', url: `https://www.youtube.com/results?search_query=${q}` },
    { title: 'Recent interview experiences (web search)', url: `https://www.google.com/search?q=${q}&tbs=qdr:y` },
  ];
}
