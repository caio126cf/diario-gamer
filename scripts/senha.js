'use strict';

/**
 * Define a senha do dono: `npm run senha`.
 *
 * Pede a senha (sem mostrar na tela), grava no arquivo .env apenas o hash
 * (OWNER_PASSWORD_HASH) e um segredo de sessão (SESSION_SECRET), e mostra os
 * dois valores para você copiar nas variáveis de ambiente da hospedagem.
 * O .env fica fora do Git (.gitignore): nunca o envie para o GitHub.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { hashPassword } = require('../server');

const ENV_FILE = path.join(__dirname, '..', '.env');
const MIN_LENGTH = 10;

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Não ecoa o que é digitado.
    rl._writeToOutput = (text) => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

function setEnvValue(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, line) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
}

async function main() {
  const password = await ask(`Nova senha do dono (mínimo ${MIN_LENGTH} caracteres): `);
  if (password.length < MIN_LENGTH) {
    console.error(`A senha precisa ter pelo menos ${MIN_LENGTH} caracteres. Nada foi alterado.`);
    process.exit(1);
  }
  const again = await ask('Repita a senha: ');
  if (again !== password) {
    console.error('As senhas não conferem. Nada foi alterado.');
    process.exit(1);
  }
  let text = '';
  try { text = fs.readFileSync(ENV_FILE, 'utf8'); } catch { /* ainda não existe */ }
  const hash = hashPassword(password);
  const existingSecret = (text.match(/^SESSION_SECRET=(.+)$/m) || [])[1];
  const secret = existingSecret || crypto.randomBytes(32).toString('hex');
  text = setEnvValue(text, 'OWNER_PASSWORD_HASH', hash);
  text = setEnvValue(text, 'SESSION_SECRET', secret);
  fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  console.log('');
  console.log('Senha salva (só o hash) em .env. Reinicie o servidor (npm start).');
  console.log('Na hospedagem, crie estas duas variáveis de ambiente:');
  console.log('');
  console.log(`  OWNER_PASSWORD_HASH=${hash}`);
  console.log(`  SESSION_SECRET=${secret}`);
  console.log('');
}

main();
