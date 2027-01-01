'use strict';
/* Removes e-mail addresses, links, passwords and keys from anything written to or shown in the logs. Shared by the app and the desktop process. */
(function (root) {
  const RULES = [
    [/(Saved (?:text )?(?:snippet|item)) "[^"]*"/g, '$1'],   // older entries quoted the snippet itself
    [/\bBearer\s+[^\s"',;]+/gi, 'Bearer [hidden]'],
    [/[A-Za-z0-9._%+*-]+@[A-Za-z0-9*-]+(?:\.[A-Za-z0-9*-]+)+/g, '[email]'],
    [/\b(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|tel:|data:[a-z]+\/)[^\s"'<>]*/gi, '[link]'],
    [/\bwww\.[^\s"'<>]+/gi, '[link]'],
    [/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|co|me|ai|gov|edu|eg|info|cloud|xyz|sa|ae|uk)\b(?::\d+)?(?:\/[^\s"'<>]*)?/gi, '[link]'],
    [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/[^\s"'<>]*)?/g, '[link]'],
    [/\b(password|passwd|passcode|passphrase|pass|pwd|pw|secret|token|tok|api[_ -]?key|client[_ -]?secret|authorization|auth|otp|pin)(["']?\s*(?:[:=]|\bis\b)\s*)(?!\[hidden\])("[^"]*"|'[^']*'|[^\s,;&"'}\]]+)/gi, '$1$2[hidden]'],
    [/(كلمة\s*(?:السر|المرور)\s*[:=]?\s*)\S+/g, '$1[hidden]'],
    [/\b(code(?:\s+is)?\s*[:=]?\s*)\d{6}\b/gi, '$1[hidden]'],
    [/\b[A-Za-z0-9_-]{32,}\b/g, '[hidden]'],
  ];
  const redact = (v) => RULES.reduce((s, [re, to]) => s.replace(re, to), String(v == null ? '' : v));
  if (typeof module !== 'undefined' && module.exports) module.exports = redact; else root.redact = redact;
})(globalThis);
