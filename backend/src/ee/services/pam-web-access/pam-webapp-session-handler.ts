import net from "node:net";

import { logger } from "@app/lib/logger";

import {
  resolveEndReason,
  SessionEndReason,
  TSessionContext,
  TSessionHandlerResult,
  WebAppMsgType,
  WsMessageType
} from "./pam-web-access-types";

// ---------------------------------------------------------------------------
// Relay framing helpers
// ---------------------------------------------------------------------------

/**
 * Write a framed message to a TCP socket:
 *   [4-byte big-endian total payload length][1-byte type][payload bytes]
 */
const writeFramedMessage = (socket: net.Socket, msgType: number, payload: Buffer): void => {
  const totalLen = 1 + payload.length;
  const header = Buffer.allocUnsafe(5);
  header.writeUInt32BE(totalLen, 0);
  header[4] = msgType;
  socket.write(Buffer.concat([header, payload]));
};

/**
 * Attach a buffered framed-message reader to a TCP socket.
 * Calls `onMessage` for every complete message received.
 */
const readFramedMessages = (
  socket: net.Socket,
  onMessage: (msgType: number, payload: Buffer) => void
): void => {
  let buf = Buffer.alloc(0);

  socket.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);

    while (buf.length >= 5) {
      const totalLen = buf.readUInt32BE(0);
      if (buf.length < 4 + totalLen) break;

      const msgType = buf[4];
      const payload = buf.slice(5, 4 + totalLen);
      buf = buf.slice(4 + totalLen);

      onMessage(msgType, payload);
    }
  });
};

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export const handleWebAppSession = async (ctx: TSessionContext): Promise<TSessionHandlerResult> => {
  const { socket, relayPort, sessionId, sendMessage, sendSessionEnd, isNearSessionExpiry, onCleanup } = ctx;

  return new Promise((resolve, reject) => {
    const relay = net.connect({ host: "localhost", port: relayPort });

    relay.on("connect", () => {
      logger.info({ sessionId }, "WebApp relay connection established");

      // Send "ready" to the browser so it knows the session is live.
      sendMessage({ type: WsMessageType.Ready, data: "" });

      // relay → browser: frames and page-info updates
      let frameCount = 0;
      readFramedMessages(relay, (msgType, payload) => {
        if (msgType === WebAppMsgType.Frame) {
          frameCount += 1;
          logger.debug({ sessionId, frameCount, bytes: payload.length }, "WebApp frame received from relay");
          // Send raw JPEG bytes as a binary WebSocket frame.
          if (socket.readyState === socket.OPEN) {
            socket.send(payload);
          } else {
            logger.warn({ sessionId, readyState: socket.readyState }, "WebApp frame dropped — WebSocket not open");
          }
        } else if (msgType === WebAppMsgType.PageInfo) {
          try {
            const { url, title } = JSON.parse(payload.toString()) as { url: string; title: string };
            sendMessage({ type: WsMessageType.PageInfo, url, title });
          } catch {
            logger.debug({ sessionId }, "Failed to parse PAGE_INFO message");
          }
        }
      });

      // browser → relay: input events
      socket.on("message", (rawData: Buffer | ArrayBuffer | Buffer[]) => {
        let data: string;
        if (Buffer.isBuffer(rawData)) data = rawData.toString();
        else if (Array.isArray(rawData)) data = Buffer.concat(rawData).toString();
        else data = Buffer.from(rawData).toString();

        let parsed: { type: string; data: string } | null = null;
        try {
          parsed = JSON.parse(data) as { type: string; data: string };
        } catch {
          return;
        }

        if (parsed.type === WsMessageType.WebAppInput) {
          // data field contains JSON: { msgType: number, payload: object }
          try {
            const { msgType, payload } = JSON.parse(parsed.data) as {
              msgType: number;
              payload: Record<string, unknown>;
            };
            writeFramedMessage(relay, msgType, Buffer.from(JSON.stringify(payload)));
          } catch {
            logger.debug({ sessionId }, "Failed to parse WebAppInput message");
          }
        } else if (parsed.type === WsMessageType.Control && parsed.data === "quit") {
          writeFramedMessage(relay, WebAppMsgType.Close, Buffer.alloc(0));
        }
      });

      relay.on("close", () => {
        sendSessionEnd(resolveEndReason(isNearSessionExpiry));
        onCleanup();
        socket.close();
      });

      relay.on("error", (err) => {
        logger.error(err, "WebApp relay socket error");
        sendSessionEnd(SessionEndReason.ConnectionLost);
        onCleanup();
        socket.close();
      });

      resolve({
        cleanup: async () => {
          try {
            writeFramedMessage(relay, WebAppMsgType.Close, Buffer.alloc(0));
          } catch {
            // best-effort close signal
          }
          relay.destroy();
        }
      });
    });

    relay.on("error", (err) => {
      logger.error(err, "WebApp relay connection failed");
      reject(err);
    });
  });
};
