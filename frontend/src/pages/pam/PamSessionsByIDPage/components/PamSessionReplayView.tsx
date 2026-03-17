import { useState } from "react";
import { faArrowUpRightFromSquare, faDownload } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import FileSaver from "file-saver";

import { createNotification } from "@app/components/notifications";
import { Button } from "@app/components/v2";
import { apiRequest } from "@app/config/request";

type Props = {
  sessionId: string;
};

export const PamSessionReplayView = ({ sessionId }: Props) => {
  const traceUrl = `/api/v1/pam/sessions/${sessionId}/replay-trace`;
  const traceViewerSrc = "/playwright-trace-viewer/index.html";
  const [isOpening, setIsOpening] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const fetchTraceBlob = async () => {
    const response = await apiRequest.get(traceUrl, {
      responseType: "blob"
    });

    return response.data as Blob;
  };

  const handleOpenReplayViewer = async () => {
    const viewerWindow = window.open("", "_blank");
    if (!viewerWindow) {
      createNotification({
        type: "error",
        text: "Unable to open the replay viewer window. Please allow pop-ups and try again."
      });
      return;
    }

    setIsOpening(true);

    try {
      const traceBlob = await fetchTraceBlob();
      viewerWindow.location.href = traceViewerSrc;

      const traceFile = new File([traceBlob], `pam-session-${sessionId}-trace.zip`, {
        type: "application/zip"
      });

      let attempts = 0;
      const maxAttempts = 40;
      const sendTraceToViewer = () => {
        if (viewerWindow.closed) {
          window.clearInterval(intervalId);
          return;
        }

        attempts += 1;
        viewerWindow.postMessage(
          {
            method: "load",
            params: {
              trace: traceFile
            }
          },
          window.location.origin
        );

        if (attempts >= maxAttempts) {
          window.clearInterval(intervalId);
        }
      };

      const intervalId = window.setInterval(sendTraceToViewer, 250);
      sendTraceToViewer();
      window.setTimeout(() => window.clearInterval(intervalId), maxAttempts * 250);
    } catch {
      viewerWindow.close();
      createNotification({
        type: "error",
        text: "Failed to load the session replay trace."
      });
    } finally {
      setIsOpening(false);
    }
  };

  const handleDownloadTrace = async () => {
    setIsDownloading(true);

    try {
      const traceBlob = await fetchTraceBlob();
      FileSaver.saveAs(traceBlob, `pam-session-${sessionId}-trace.zip`);
    } catch {
      createNotification({
        type: "error",
        text: "Failed to download the session replay trace."
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="flex min-h-[420px] flex-col justify-center rounded-md border border-mineshaft-700 bg-bunker-900 p-6">
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <h4 className="mb-3 text-xl font-medium text-white">Session Replay Ready</h4>
        <p className="mb-6 text-sm text-bunker-300">
          The Playwright trace viewer opens in a separate page so it can run without the parent app&apos;s iframe
          restrictions.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            colorSchema="primary"
            onClick={handleOpenReplayViewer}
            leftIcon={<FontAwesomeIcon icon={faArrowUpRightFromSquare} />}
            isLoading={isOpening}
          >
            Open Replay Viewer
          </Button>
          <Button
            colorSchema="secondary"
            onClick={handleDownloadTrace}
            leftIcon={<FontAwesomeIcon icon={faDownload} />}
            isLoading={isDownloading}
          >
            Download Trace
          </Button>
        </div>
      </div>
    </div>
  );
};
