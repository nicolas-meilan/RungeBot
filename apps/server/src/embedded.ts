import { connectToParent, runEmbeddedServer } from './embeddedServer';

/**
 * Entry point of the server as a child process (the desktop app's utility process, or a Node fork): it talks
 * with its parent through the messages in @runge-bot/contracts/serverProcess. From a terminal, use start.js.
 */
const parent = connectToParent();
if (parent) {
  void runEmbeddedServer(parent, (code) => process.exit(code));
} else {
  console.error('embedded.js runs as a child process of the desktop app. From a terminal, run yarn start.');
  process.exitCode = 1;
}
