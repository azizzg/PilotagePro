
require('dotenv').config();

const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

async function main() {
  const rl = readline.createInterface({ input: stdin, output: stdout });

  try {
    const fullName = (await rl.question('Administrator full name: ')).trim();
    const email = (await rl.question('Administrator email: ')).trim().toLowerCase();
    const password = await rl.question('Administrator password (12+ characters): ');

    if (fullName.length < 2 || fullName.length > 100) {
      throw new Error('Name must contain between 2 and 100 characters.');
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Invalid email address.');
    }

    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new Error('Password must be at least 12 characters and no more than 72 UTF-8 bytes.');
    }

    const pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });

    try {
      const hash = await bcrypt.hash(password, 12);

      await pool.execute(
        `INSERT INTO users (full_name, email, password_hash, role)
         VALUES (?, ?, ?, 'admin')
         ON DUPLICATE KEY UPDATE
           full_name = VALUES(full_name),
           password_hash = VALUES(password_hash),
           role = 'admin',
           is_active = TRUE`,
        [fullName, email, hash]
      );

      console.log(`Administrator account created/updated for ${email}`);
    } finally {
      await pool.end();
    }
  } finally {
    rl.close();
  }
}

main().catch((error) => {
  console.error('Could not create administrator:', error.message);
  process.exitCode = 1;
});
