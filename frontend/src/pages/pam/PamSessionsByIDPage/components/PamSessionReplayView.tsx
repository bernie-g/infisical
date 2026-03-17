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

type TRRWebRecording = {
  format: "rrweb";
  events: unknown[];
};

export const PamSessionReplayView = ({ sessionId }: Props) => {
  const traceUrl = `/api/v1/pam/sessions/${sessionId}/replay-trace`;
  const traceViewerSrc = "/rrweb-player/index.html";
  const [isOpening, setIsOpening] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const fetchReplayBlob = async () => {
    const response = await apiRequest.get(traceUrl, {
      responseType: "blob"
    });

    return response.data as Blob;
  };

  const fetchReplayRecording = async (): Promise<TRRWebRecording> => {
    const replayBlob = await fetchReplayBlob();
    const parsed = JSON.parse(await replayBlob.text()) as TRRWebRecording;

    if (parsed.format !== "rrweb" || !Array.isArray(parsed.events)) {
      throw new Error("Invalid rrweb recording payload");
    }

    return parsed;
  };

  const handleOpenReplayViewer = async () => {
    setIsOpening(true);

    try {
      const recording = await fetchReplayRecording();
      const storageKey = `pam-rrweb-replay:${sessionId}:${Date.now()}`;
      localStorage.setItem(storageKey, JSON.stringify(recording));

      const viewerWindow = window.open(`${traceViewerSrc}?recordingKey=${encodeURIComponent(storageKey)}`, "_blank");
      if (!viewerWindow) {
        localStorage.removeItem(storageKey);
        createNotification({
          type: "error",
          text: "Unable to open the replay viewer window. Please allow pop-ups and try again."
        });
        return;
      }
    } catch {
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
      const replayBlob = await fetchReplayBlob();
      FileSaver.saveAs(replayBlob, `pam-session-${sessionId}-replay.json`);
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
          The rrweb replay viewer opens in a separate page so it can run cleanly outside the parent app&apos;s CSP and
          iframe restrictions.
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
