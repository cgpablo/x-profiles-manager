/**
 * Automatizaciones sobre una pestaña del navegador integrado, por CDP (`webContents.debugger`).
 * Son las mismas que hace el lanzador externo por websocket (login, PIN), con el mismo ritmo.
 */

import type { WebContents } from 'electron';
import type { CdpTarget, Send } from '../threadComposer';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Ejecutor CDP para `runCdp`: engancha el depurador de la pestaña durante la tarea y lo suelta al acabar. */
export function debuggerTarget(contents: WebContents): CdpTarget {
  return {
    async run<T>(task: (send: Send) => Promise<T>, timeoutMs: number): Promise<T | null> {
      const attachedBefore = contents.debugger.isAttached();
      try {
        if (!attachedBefore) contents.debugger.attach('1.3');
      } catch (error: any) {
        console.error(`[Embedded] Could not attach the debugger: ${error?.message}`);
        return null;
      }

      const send: Send = async (method, params = {}) => {
        try {
          return await contents.debugger.sendCommand(method, params);
        } catch (error: any) {
          return { error: { message: error?.message ?? String(error) } };
        }
      };

      let timer: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          task(send),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs);
          }),
        ]);
      } catch (error: any) {
        console.error(`[Embedded] Task error: ${error?.message}`);
        return null;
      } finally {
        clearTimeout(timer);
        if (!attachedBefore) {
          try { contents.debugger.detach(); } catch {}
        }
      }
    },
  };
}

async function pollForElement(send: Send, selector: string, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const result = await send('Runtime.evaluate', { expression: `!!document.querySelector(${JSON.stringify(selector)})` });
    if (result?.result?.value === true) return true;
    await sleep(500);
  }
  return false;
}

async function pollForUrlPath(send: Send, pathSubstring: string, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const result = await send('Runtime.evaluate', { expression: 'location.pathname' });
    const current = result?.result?.value;
    if (typeof current === 'string' && current.includes(pathSubstring)) return true;
    await sleep(400);
  }
  return false;
}

async function pressKey(send: Send, key: string, code: string, keyCode: number, text?: string): Promise<void> {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
    ...(text ? { text, unmodifiedText: text } : {}),
  });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
}

const pressEnter = (send: Send) => pressKey(send, 'Enter', 'Enter', 13, '\r');
const pressTab = (send: Send) => pressKey(send, 'Tab', 'Tab', 9);

async function typeText(send: Send, text: string, delayMs: number): Promise<void> {
  for (const char of text) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: char, text: char });
    await sleep(delayMs);
  }
}

const USERNAME_INPUT = 'input[autocomplete="username"], input[name="text"], input[type="text"]';
const PASSWORD_INPUT = 'input[type="password"], input[name="password"]';

const focusScript = (selector: string) => `(function() {
  const input = document.querySelector(${JSON.stringify(selector)});
  if (!input) return false;
  input.focus();
  input.click();
  return true;
})()`;

/** Inicia sesión en X: usuario, Enter, espera a la contraseña (hasta 60 s para pasos intermedios), contraseña y Enter. */
export async function loginSequence(send: Send, username: string, password: string): Promise<boolean> {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: 'https://x.com/i/flow/login' });

  if (!(await pollForElement(send, USERNAME_INPUT, 10000))) {
    console.error('[AutoLogin] Username field not found');
    return false;
  }
  await sleep(500);
  await send('Runtime.evaluate', { expression: focusScript(USERNAME_INPUT) });
  await sleep(200);
  await typeText(send, username, 30);
  await sleep(500);
  await pressEnter(send);

  if (!(await pollForElement(send, PASSWORD_INPUT, 60000))) {
    console.error('[AutoLogin] Password field never appeared');
    return false;
  }
  await sleep(1200);
  const focused = await send('Runtime.evaluate', { expression: focusScript(PASSWORD_INPUT) });
  if (!focused?.result?.value) {
    console.error('[AutoLogin] Could not focus the password field');
    return false;
  }
  await sleep(300);
  await typeText(send, password, 30);
  await sleep(500);
  await pressEnter(send);
  return true;
}

/**
 * Lleva la pestaña a /i/chat y, si hay PIN y X pide recuperarlo, lo escribe dígito a dígito.
 * Sin PIN solo hace la redirección.
 */
export async function pinSequence(send: Send, alreadyOnPinRecovery: boolean, pin: string | null): Promise<boolean> {
  await send('Page.enable');
  await send('Runtime.enable');

  if (!pin) {
    if (!alreadyOnPinRecovery) await send('Page.navigate', { url: 'https://x.com/i/chat' });
    return true;
  }

  let onPinRecovery = alreadyOnPinRecovery;
  if (!onPinRecovery) {
    await send('Page.navigate', { url: 'https://x.com/i/chat' });
    await sleep(1000);
    onPinRecovery = await pollForUrlPath(send, '/i/chat/pin/recovery', 8000);
  }
  if (!onPinRecovery) return true;

  await pressTab(send);
  await sleep(500);
  await typeText(send, pin, 500);
  return true;
}
