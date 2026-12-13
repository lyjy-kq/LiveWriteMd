/** Chromium CDP 打印：等待页面打印标记后再生成 PDF。 */

import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import WebSocketClient from 'ws';

interface CdpMessage {
    id?: number;
    method?: string;
    params?: Record<string, unknown>;
    result?: Record<string, unknown>;
    error?: { message?: string };
    sessionId?: string;
}

/** 极简 CDP 客户端；只覆盖打开页面、轮询就绪和打印三条命令。 */
class CdpConnection {
    private readonly ws: WebSocketClient;
    private sequence = 0;
    private readonly pending = new Map<
        number,
        { resolve: (value: CdpMessage) => void; reject: (error: Error) => void }
    >();

    private constructor(ws: WebSocketClient) {
        this.ws = ws;
        ws.on('message', (data) => {
            const payload =
                typeof data === 'string'
                    ? data
                    : Array.isArray(data)
                      ? Buffer.concat(data).toString('utf8')
                      : Buffer.from(data).toString('utf8');
            let message: CdpMessage;
            try {
                message = JSON.parse(payload) as CdpMessage;
            } catch {
                return;
            }
            if (!message.id) return;
            const waiter = this.pending.get(message.id);
            if (!waiter) return;
            this.pending.delete(message.id);
            if (message.error) {
                waiter.reject(
                    new Error(message.error.message || '浏览器调试命令失败')
                );
            } else {
                waiter.resolve(message);
            }
        });
    }

    static async connect(url: string): Promise<CdpConnection> {
        const ws = new WebSocketClient(url);
        await new Promise<void>((resolve, reject) => {
            ws.once('open', () => resolve());
            ws.once('error', () => reject(new Error('连接浏览器调试端口失败')));
        });
        return new CdpConnection(ws);
    }

    send(
        method: string,
        params: Record<string, unknown> = {},
        sessionId?: string
    ): Promise<CdpMessage> {
        const id = ++this.sequence;
        const message = { id, method, params, ...(sessionId ? { sessionId } : {}) };
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify(message));
        });
    }

    close(): void {
        try {
            this.ws.close();
        } catch {
            /* 已经关闭 */
        }
    }
}

/** 等浏览器把 DevTools WebSocket 地址写到 stderr。 */
function waitForDevToolsUrl(
    child: ChildProcess,
    timeoutMs = 15000
): Promise<string> {
    return new Promise((resolve, reject) => {
        let buffer = '';
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('等待浏览器调试端口超时'));
        }, timeoutMs);
        const onData = (chunk: Buffer | string): void => {
            buffer += chunk.toString();
            const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
            if (!match) return;
            cleanup();
            resolve(match[1]);
        };
        const onExit = (): void => {
            cleanup();
            reject(new Error(`浏览器提前退出：${buffer.slice(-400)}`));
        };
        const cleanup = (): void => {
            clearTimeout(timer);
            child.stderr?.off('data', onData);
            child.off('exit', onExit);
        };
        child.stderr?.on('data', onData);
        child.on('exit', onExit);
    });
}

/**
 * 用 CDP 等待页面自己报告打印就绪，再生成 PDF。
 *
 * 命令行 --print-to-pdf 在 load 事件后就落盘，异步构建的幻灯片只剩
 * 封面一页。这里显式轮询 presentationEntry 写入的 printReady 标记。
 */
export async function printReadyHtml(
    browser: string,
    htmlPath: string,
    pdfPath: string,
    profileDir: string
): Promise<void> {
    const child = spawn(
        browser,
        [
            '--headless=new',
            '--disable-gpu',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-extensions',
            `--user-data-dir=${profileDir}`,
            '--remote-debugging-port=0',
            'about:blank',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
    );
    let connection: CdpConnection | null = null;
    try {
        const wsUrl = await waitForDevToolsUrl(child);
        connection = await CdpConnection.connect(wsUrl);
        const created = await connection.send('Target.createTarget', {
            url: pathToFileURL(htmlPath).href,
        });
        const targetId = String(created.result?.targetId ?? '');
        if (!targetId) throw new Error('浏览器没有创建打印页面');
        const attached = await connection.send('Target.attachToTarget', {
            targetId,
            flatten: true,
        });
        const sessionId = String(attached.result?.sessionId ?? '');
        if (!sessionId) throw new Error('浏览器没有附加到打印页面');
        await connection.send('Page.enable', {}, sessionId);
        await connection.send('Runtime.enable', {}, sessionId);

        const deadline = Date.now() + 90000;
        let ready = false;
        while (Date.now() < deadline) {
            const evaluated = await connection.send(
                'Runtime.evaluate',
                {
                    expression:
                        "document.documentElement.dataset.printReady === '1'",
                    returnByValue: true,
                },
                sessionId
            );
            const remote = evaluated.result?.result as
                | { value?: unknown }
                | undefined;
            if (remote?.value === true) {
                ready = true;
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        if (!ready) throw new Error('幻灯片分页在 90 秒内没有完成');

        const printed = await connection.send(
            'Page.printToPDF',
            {
                printBackground: true,
                preferCSSPageSize: true,
                paperWidth: 13.333333,
                paperHeight: 7.5,
                marginTop: 0,
                marginBottom: 0,
                marginLeft: 0,
                marginRight: 0,
            },
            sessionId
        );
        const data = String(printed.result?.data ?? '');
        if (!data) throw new Error('浏览器没有返回 PDF 数据');
        await fs.writeFile(pdfPath, Buffer.from(data, 'base64'));
        await connection.send('Browser.close').catch(() => undefined);
    } finally {
        connection?.close();
        if (child.exitCode === null) child.kill('SIGKILL');
    }
}
