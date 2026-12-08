// Onde cada navegador procura hosts de Native Messaging (instalação por usuário).
// Fonte: developer.chrome.com/docs/extensions/develop/concepts/native-messaging
// (Chrome, Chrome for Testing e Chromium). Edge e Brave seguem o mesmo
// esquema, mas não constam na documentação do Chrome: suporte "melhor esforço".

import { join } from 'node:path';
import { HOST_NAME } from '../host/constants.js';

export function browserTargets(platform, home, env = {}) {
  if (platform === 'darwin') {
    const base = join(home, 'Library', 'Application Support');
    return [
      { name: 'Google Chrome', profileDir: join(base, 'Google', 'Chrome') },
      { name: 'Chrome for Testing', profileDir: join(base, 'Google', 'ChromeForTesting') },
      { name: 'Chromium', profileDir: join(base, 'Chromium') },
      { name: 'Microsoft Edge', profileDir: join(base, 'Microsoft Edge'), unofficial: true },
      { name: 'Brave', profileDir: join(base, 'BraveSoftware', 'Brave-Browser'), unofficial: true }
    ].map((t) => ({ ...t, kind: 'file', dir: join(t.profileDir, 'NativeMessagingHosts') }));
  }
  if (platform === 'linux') {
    const config = env.XDG_CONFIG_HOME || join(home, '.config');
    return [
      { name: 'Google Chrome', profileDir: join(config, 'google-chrome') },
      { name: 'Chrome for Testing', profileDir: join(config, 'google-chrome-for-testing') },
      { name: 'Chromium', profileDir: join(config, 'chromium') },
      { name: 'Microsoft Edge', profileDir: join(config, 'microsoft-edge'), unofficial: true },
      { name: 'Brave', profileDir: join(config, 'BraveSoftware', 'Brave-Browser'), unofficial: true }
    ].map((t) => ({ ...t, kind: 'file', dir: join(t.profileDir, 'NativeMessagingHosts') }));
  }
  if (platform === 'win32') {
    // No Windows o manifest fica em qualquer lugar; o registro aponta para ele.
    return [
      { name: 'Google Chrome', key: 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts' },
      { name: 'Chromium', key: 'HKCU\\Software\\Chromium\\NativeMessagingHosts' },
      { name: 'Microsoft Edge', key: 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts', unofficial: true },
      { name: 'Brave', key: 'HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts', unofficial: true }
    ].map((t) => ({ ...t, kind: 'registry', key: `${t.key}\\${HOST_NAME}` }));
  }
  throw new Error(`sistema não suportado: ${platform}`);
}

export const hostManifestFileName = `${HOST_NAME}.json`;

// Pasta onde o instalador copia o host. Fica fora do repositório porque, no
// macOS, o navegador não pode executar scripts em pastas protegidas como
// Documentos, Mesa ou Downloads (onde muita gente clona projetos).
export function appDataDir(platform, home, env = {}) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'PersonalTracker');
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'PersonalTracker');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'personal-tracker');
}

// Arquivos do host copiados pelo instalador.
export const HOST_FILES = ['host.js', 'handlers.js', 'claude.js', 'protocol.js', 'constants.js', 'system-prompt.md'];

export function buildHostManifest(wrapperPath, extensionOrigin) {
  return {
    name: HOST_NAME,
    description: 'Personal Tracker: gera o relatório diário com o Claude Code',
    path: wrapperPath,
    type: 'stdio',
    allowed_origins: [extensionOrigin]
  };
}

// Aspas simples no sh: fecha, escapa e reabre.
export const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// Script que o Chrome executa. Usa caminhos completos porque o Chrome pode
// não herdar o PATH do terminal.
export function buildWrapper(platform, nodePath, hostScriptPath) {
  if (platform === 'win32') {
    return `@echo off\r\n"${nodePath}" "${hostScriptPath}" %*\r\n`;
  }
  return `#!/bin/sh\n# Gerado por installer/install.js\nexec ${shQuote(nodePath)} ${shQuote(hostScriptPath)} "$@"\n`;
}
