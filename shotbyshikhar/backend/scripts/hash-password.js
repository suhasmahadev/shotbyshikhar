// Usage: npm run hash-password -- "your-strong-password"
// Prints the value for ADMIN_PASSWORD_HASH in backend/.env
import { hashPassword } from '../lib/auth.js';

const pw = process.argv[2];
if (!pw || pw.length < 10) {
  console.error('Give a password of at least 10 characters: npm run hash-password -- "your-password"');
  process.exit(1);
}
console.log(hashPassword(pw));
