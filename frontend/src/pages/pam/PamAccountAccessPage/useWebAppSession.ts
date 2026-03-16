import { useCallback, useEffect, useRef, useState } from "react";

import { apiRequest } from "@app/config/request";

import { WsMessageType } from "./web-access-types";

// WebApp relay protocol message types (mirrors WebAppMsgType in pam-web-access-types.ts)
const WA = {
  MouseMove: 0x03,
  MouseDown: 0x04,
  MouseUp: 0x05,
  KeyDown: 0x06,
  KeyUp: 0x07,
  KeyChar: 0x08,
  Scroll: 0x09,
  Resize: 0x0a,
  Navigate: 0x0b
} as const;

type UseWebAppSessionOptions = {
  accountId: string;
  projectId: string;
  onSessionEnd?: () => void;
};

type PageInfo = {
  url: string;
  title: string;
};

/** Send an input event over the WebSocket to the gateway. */
const sendInput = (ws: WebSocket, msgType: number, payload: Record<string, unknown>): void => {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(
    JSON.stringify({
      type: WsMessageType.WebAppInput,
      data: JSON.stringify({ msgType, payload })
    })
  );
};

/**
 * Map a KeyboardEvent to the CDP modifier bitmask.
 * CDP: 1=Alt, 2=Ctrl, 4=Meta, 8=Shift
 */
const cdpModifiers = (e: KeyboardEvent): number =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

export const useWebAppSession = ({ accountId, projectId, onSessionEnd }: UseWebAppSessionOptions) => {
  const [isConnected, setIsConnected] = useState(false);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const onSessionEndRef = useRef(onSessionEnd);
  const pendingViewportRef = useRef<{ width: number; height: number } | null>(null);
  const sentViewportRef = useRef<{ width: number; height: number } | null>(null);

  useEffect(() => {
    onSessionEndRef.current = onSessionEnd;
  }, [onSessionEnd]);

  const queueViewportResize = useCallback((canvas: HTMLCanvasElement) => {
    const width = Math.floor(canvas.clientWidth);
    const height = Math.floor(canvas.clientHeight);

    if (width <= 0 || height <= 0) return;

    pendingViewportRef.current = { width, height };

    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const lastSent = sentViewportRef.current;
    if (lastSent?.width === width && lastSent.height === height) return;

    sendInput(ws, WA.Resize, { width, height });
    sentViewportRef.current = { width, height };
  }, []);

  // --- WebSocket lifecycle ---

  const openWebSocket = useCallback(
    (canvas: HTMLCanvasElement, ticket: string) => {
      const { protocol, host } = window.location;
      const wsProtocol = protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(
        `${wsProtocol}//${host}/api/v1/pam/accounts/${accountId}/web-access?ticket=${encodeURIComponent(ticket)}`
      );
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onmessage = async (event) => {
        // Binary message = JPEG frame
        if (event.data instanceof ArrayBuffer) {
          const ctx2d = canvas.getContext("2d");
          if (!ctx2d) return;
          const blob = new Blob([event.data], { type: "image/jpeg" });
          const bitmap = await createImageBitmap(blob);

          // Resize canvas to match frame dimensions on first frame or on change.
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            // eslint-disable-next-line no-param-reassign
            canvas.width = bitmap.width;
            // eslint-disable-next-line no-param-reassign
            canvas.height = bitmap.height;
          }

          ctx2d.drawImage(bitmap, 0, 0);
          bitmap.close();
          return;
        }

        // Text message = JSON control
        let raw: unknown;
        try {
          raw = JSON.parse(event.data as string);
        } catch {
          return;
        }
        const msg = raw as { type: string; url?: string; title?: string; reason?: string };

        if (msg.type === WsMessageType.Ready) {
          setIsConnected(true);
          canvas.focus();
          queueViewportResize(canvas);
          requestAnimationFrame(() => {
            queueViewportResize(canvas);
            requestAnimationFrame(() => queueViewportResize(canvas));
          });
        } else if (msg.type === WsMessageType.PageInfo) {
          setPageInfo({ url: msg.url ?? "", title: msg.title ?? "" });
        } else if (msg.type === WsMessageType.SessionEnd) {
          setIsConnected(false);
          onSessionEndRef.current?.();
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        sentViewportRef.current = null;
        setIsConnected(false);
        onSessionEndRef.current?.();
      };

      ws.onerror = () => {
        // onclose always fires after onerror
      };
    },
    [accountId]
  );

  const connect = useCallback(async () => {
    const canvas = canvasEl;
    if (!canvas) return;

    try {
      const { data } = await apiRequest.post<{ ticket: string }>(
        `/api/v1/pam/accounts/${accountId}/web-access-ticket`,
        { projectId }
      );
      openWebSocket(canvas, data.ticket);
    } catch {
      // TODO: handle MFA / approval policy errors (same as useWebAccessSession)
    }
  }, [accountId, projectId, canvasEl, openWebSocket]);

  const disconnect = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: WsMessageType.Control, data: "quit" }));
      }
      ws.close();
    }
  }, []);

  const reconnect = useCallback(() => {
    disconnect();
    connect();
  }, [disconnect, connect]);

  // --- Canvas event listeners ---

  useEffect(() => {
    const canvas = canvasEl;
    if (!canvas || !accountId) return undefined;

    // Auto-connect when the canvas mounts
    connect();

    const getCoords = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const imageAspectRatio = canvas.width / canvas.height;
      const elementAspectRatio = rect.width / rect.height;

      let renderedWidth = rect.width;
      let renderedHeight = rect.height;
      let offsetX = 0;
      let offsetY = 0;

      // Match CSS object-fit: contain so pointer mapping ignores letterboxed space.
      if (imageAspectRatio > elementAspectRatio) {
        renderedHeight = rect.width / imageAspectRatio;
        offsetY = (rect.height - renderedHeight) / 2;
      } else {
        renderedWidth = rect.height * imageAspectRatio;
        offsetX = (rect.width - renderedWidth) / 2;
      }

      const localX = e.clientX - rect.left - offsetX;
      const localY = e.clientY - rect.top - offsetY;

      // Ignore clicks in the padded bars outside the rendered image.
      if (localX < 0 || localY < 0 || localX > renderedWidth || localY > renderedHeight) {
        return null;
      }

      return {
        x: (localX / renderedWidth) * canvas.width,
        y: (localY / renderedHeight) * canvas.height
      };
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!wsRef.current) return;
      const coords = getCoords(e);
      if (!coords) return;
      sendInput(wsRef.current, WA.MouseMove, coords);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (!wsRef.current) return;
      const coords = getCoords(e);
      if (!coords) return;
      canvas.focus();
      sendInput(wsRef.current, WA.MouseDown, { ...coords, button: e.button });
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!wsRef.current) return;
      const coords = getCoords(e);
      if (!coords) return;
      sendInput(wsRef.current, WA.MouseUp, { ...coords, button: e.button });
    };

    const onWheel = (e: WheelEvent) => {
      if (!wsRef.current) return;
      const coords = getCoords(e);
      if (!coords) return;
      e.preventDefault();
      sendInput(wsRef.current, WA.Scroll, {
        ...coords,
        deltaX: e.deltaX,
        deltaY: e.deltaY
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!wsRef.current) return;
      e.preventDefault();
      sendInput(wsRef.current, WA.KeyDown, {
        key: e.key,
        code: e.code,
        modifiers: cdpModifiers(e)
      });
      // For printable characters also send a char event for text input.
      if (e.key.length === 1) {
        sendInput(wsRef.current, WA.KeyChar, { text: e.key });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!wsRef.current) return;
      e.preventDefault();
      sendInput(wsRef.current, WA.KeyUp, {
        key: e.key,
        code: e.code,
        modifiers: cdpModifiers(e)
      });
    };

    const onResize = () => {
      queueViewportResize(canvas);
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(canvas);

    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mousedown", onMouseDown);
    canvas.addEventListener("mouseup", onMouseUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("keydown", onKeyDown);
    canvas.addEventListener("keyup", onKeyUp);
    canvas.setAttribute("tabindex", "0");

    return () => {
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("mouseup", onMouseUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("keyup", onKeyUp);
      resizeObserver.disconnect();
      disconnect();
      setIsConnected(false);
    };
  }, [canvasEl, accountId, connect, disconnect, queueViewportResize]);

  const canvasRef = useCallback((node: HTMLCanvasElement | null) => {
    setCanvasEl(node);
  }, []);

  return { canvasRef, isConnected, pageInfo, disconnect, reconnect };
};
