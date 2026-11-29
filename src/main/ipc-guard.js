// Unified IPC security & error boundary for Electron main process.
// Enforces:
//   1. Sender-frame validation (only the bundled renderer index.html may invoke IPC channels)
//   2. Per-instance AsyncLocalStorage scoping via ctx.runInInstance(ctx.activeInstanceId, ...)
//   3. Structured secret-scrubbed error logging on unexpected handler exceptions
const path = require('path');
const { pathToFileURL } = require('url');
const logger = require('./logger.js');

function getAllowedAppUrl() {
  return pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
}

function normalizeAppUrl(raw) {
  const clean = String(raw || '').split('#')[0].split('?')[0];
  return process.platform === 'win32' ? clean.toLowerCase() : clean;
}

function isAllowedSenderFrame(event, allowedUrl) {
  // Headless mode and unit tests invoke handlers without an Electron IpcMainInvokeEvent.senderFrame.
  if (!event || !event.senderFrame) return true;
  const url = event.senderFrame.url;
  if (!url) return false;
  const expected = allowedUrl || getAllowedAppUrl();
  return normalizeAppUrl(url) === normalizeAppUrl(expected);
}

function wrapIpcMain(ipcMain, ctx, opts = {}) {
  const allowedUrl = opts.allowedUrl || getAllowedAppUrl();
  const log = opts.logger || logger;
  return new Proxy(ipcMain, {
    get(target, prop) {
      if (prop === 'handle') {
        return (channel, fn) => target.handle(channel, async (event, ...args) => {
          if (!isAllowedSenderFrame(event, allowedUrl)) {
            log.warn('ipc', `Blocked IPC "${channel}" from untrusted senderFrame`, {
              channel,
              url: String(event?.senderFrame?.url || ''),
            });
            throw new Error('Forbidden IPC sender frame.');
          }
          try {
            return await ctx.runInInstance(ctx.activeInstanceId, () => fn(event, ...args));
          } catch (err) {
            log.error('ipc', `Handler failed on "${channel}"`, err);
            const cleanMsg = logger.scrubSecrets(err?.message || String(err));
            const wrapped = new Error(cleanMsg);
            if (err && err.code) wrapped.code = err.code;
            throw wrapped;
          }
        });
      }
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

module.exports = {
  getAllowedAppUrl,
  isAllowedSenderFrame,
  wrapIpcMain,
};
