// Local SMTP catchers for testing — nothing leaves your machine.
//   port 2525: accepts everything
//   port 2526: rejects ~10% of recipients (550) to exercise failures & rotation
// Messages are written to data/dev-inbox/*.eml.  Any username/password is accepted.
import { SMTPServer } from 'smtp-server';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const inbox = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'dev-inbox');
fs.mkdirSync(inbox, { recursive: true });

function start(port, failRate) {
  let count = 0;
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onAuth: (auth, _s, cb) => cb(null, { user: auth.username }),
    onRcptTo: (addr, _s, cb) => (Math.random() < failRate ? cb(Object.assign(new Error('Mailbox unavailable (simulated)'), { responseCode: 550 })) : cb()),
    onData(stream, session, cb) {
      const file = path.join(inbox, `${Date.now()}-${port}-${++count}.eml`);
      stream.pipe(fs.createWriteStream(file));
      stream.on('end', () => {
        console.log(`[${port}] #${count} ${session.envelope.mailFrom.address} → ${session.envelope.rcptTo.map((r) => r.address).join(', ')}`);
        cb();
      });
    },
  });
  server.listen(port, '127.0.0.1', () => console.log(`Dev SMTP listening on 127.0.0.1:${port} (fail rate ${failRate * 100}%)`));
}

start(2525, 0);
start(2526, 0.1);
