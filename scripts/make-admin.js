import { openDb } from '../server/db.js';

const email = process.argv[2]?.toLowerCase();
if (!email) throw new Error('Usage: npm run make-admin -- you@example.com');
const db = openDb(process.env.DB_FILE || 'rescue.db');
const { changes } = db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(email);
console.log(changes ? `${email} is now an admin. Reload the page.` : 'No account with that email. Sign up first.');
