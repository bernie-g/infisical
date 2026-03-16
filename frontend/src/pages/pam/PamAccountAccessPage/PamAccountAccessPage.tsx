import { useState } from "react";
import { Helmet } from "react-helmet";
import { useParams } from "@tanstack/react-router";

import { PamResourceType, useGetPamAccountById } from "@app/hooks/api/pam";

import { useWebAccessSession } from "./useWebAccessSession";
import { useWebAppSession } from "./useWebAppSession";

// ---------------------------------------------------------------------------
// Terminal session view (Postgres, SSH, etc.)
// ---------------------------------------------------------------------------

const TerminalSessionView = ({
  accountId,
  projectId,
  orgId,
  account,
  sessionEnded,
  setSessionEnded
}: {
  accountId: string;
  projectId: string;
  orgId: string;
  account: { resource: { name: string; resourceType: string }; name: string };
  sessionEnded: boolean;
  setSessionEnded: (v: boolean) => void;
}) => {
  const { containerRef, isConnected, disconnect, reconnect } = useWebAccessSession({
    accountId,
    projectId,
    orgId,
    resourceName: account.resource.name,
    accountName: account.name,
    resourceType: account.resource.resourceType,
    onSessionEnd: () => setSessionEnded(true)
  });

  const statusLabel = isConnected ? "Connected" : sessionEnded ? "Disconnected" : "Connecting";
  const statusDotClass = isConnected ? "bg-green-500" : sessionEnded ? "bg-mineshaft-400" : "bg-yellow-500";

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0d1117]">
      <div
        className="thin-scrollbar flex-1 overflow-x-auto overflow-y-hidden p-2 [&_.xterm-viewport]:thin-scrollbar"
        style={{ minHeight: 0 }}
      >
        <div ref={containerRef} className="h-full" style={{ minWidth: "100%" }} />
      </div>
      <StatusBar
        statusLabel={statusLabel}
        statusDotClass={statusDotClass}
        isConnected={isConnected}
        sessionEnded={sessionEnded}
        resourceName={account.resource.name}
        accountName={account.name}
        onDisconnect={disconnect}
        onReconnect={() => {
          setSessionEnded(false);
          reconnect();
        }}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// WebApp canvas view
// ---------------------------------------------------------------------------

const WebAppSessionView = ({
  accountId,
  projectId,
  account,
  sessionEnded,
  setSessionEnded
}: {
  accountId: string;
  projectId: string;
  account: { resource: { name: string }; name: string };
  sessionEnded: boolean;
  setSessionEnded: (v: boolean) => void;
}) => {
  const { canvasRef, isConnected, pageInfo, disconnect, reconnect } = useWebAppSession({
    accountId,
    projectId,
    onSessionEnd: () => setSessionEnded(true)
  });

  const statusLabel = isConnected ? "Connected" : sessionEnded ? "Disconnected" : "Connecting";
  const statusDotClass = isConnected ? "bg-green-500" : sessionEnded ? "bg-mineshaft-400" : "bg-yellow-500";

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0d1117]">
      <div className="flex min-h-[26px] items-center gap-2 border-b border-mineshaft-700 bg-mineshaft-900 px-3 py-1 text-xs text-mineshaft-300">
        {pageInfo && (
          <>
            <span className="truncate">{pageInfo.url}</span>
            {pageInfo.title && (
              <>
                <span className="text-mineshaft-600">—</span>
                <span className="truncate text-mineshaft-400">{pageInfo.title}</span>
              </>
            )}
          </>
        )}
      </div>
      <div className="flex-1 overflow-hidden" style={{ minHeight: 0 }}>
        <canvas
          ref={canvasRef}
          className="h-full w-full object-contain"
          style={{ display: "block", cursor: "default", outline: "none" }}
        />
      </div>
      <StatusBar
        statusLabel={statusLabel}
        statusDotClass={statusDotClass}
        isConnected={isConnected}
        sessionEnded={sessionEnded}
        resourceName={account.resource.name}
        accountName={account.name}
        onDisconnect={disconnect}
        onReconnect={() => {
          setSessionEnded(false);
          reconnect();
        }}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Shared status bar
// ---------------------------------------------------------------------------

const StatusBar = ({
  statusLabel,
  statusDotClass,
  isConnected,
  sessionEnded,
  resourceName,
  accountName,
  onDisconnect,
  onReconnect
}: {
  statusLabel: string;
  statusDotClass: string;
  isConnected: boolean;
  sessionEnded: boolean;
  resourceName: string;
  accountName: string;
  onDisconnect: () => void;
  onReconnect: () => void;
}) => (
  <div className="flex items-center justify-between border-t border-mineshaft-600 bg-mineshaft-800 px-3 py-1.5 text-xs">
    <span className="flex items-center gap-1.5">
      <span className={`inline-block size-2 rounded-full ${statusDotClass}`} />
      <span className="text-mineshaft-300">{statusLabel}</span>
      {isConnected && (
        <button type="button" onClick={onDisconnect} className="ml-2 text-mineshaft-400 hover:text-red-400">
          Disconnect
        </button>
      )}
      {sessionEnded && (
        <button type="button" onClick={onReconnect} className="ml-2 text-mineshaft-400 hover:text-green-400">
          Reconnect
        </button>
      )}
    </span>
    <div className="flex items-center gap-4">
      <span>
        <span className="text-mineshaft-400">Resource:</span>{" "}
        <span className="text-mineshaft-300">{resourceName}</span>
      </span>
      <span className="text-mineshaft-500">|</span>
      <span>
        <span className="text-mineshaft-400">Account:</span>{" "}
        <span className="text-mineshaft-300">{accountName}</span>
      </span>
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// Page root
// ---------------------------------------------------------------------------

const PageContent = () => {
  const params = useParams({
    strict: false
  }) as {
    accountId?: string;
    projectId?: string;
    orgId?: string;
    resourceType?: string;
    resourceId?: string;
  };

  const { accountId, projectId, orgId } = params;
  const { data: account, isPending } = useGetPamAccountById(accountId);
  const [sessionEnded, setSessionEnded] = useState(false);

  if (isPending) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0d1117] text-mineshaft-300">
        Loading...
      </div>
    );
  }

  if (!account) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0d1117]">
        <p className="text-mineshaft-300">Could not find PAM Account with ID {accountId}</p>
      </div>
    );
  }

  if (account.resource.resourceType === PamResourceType.WebApp) {
    return (
      <WebAppSessionView
        accountId={accountId!}
        projectId={projectId!}
        account={account}
        sessionEnded={sessionEnded}
        setSessionEnded={setSessionEnded}
      />
    );
  }

  return (
    <TerminalSessionView
      accountId={accountId!}
      projectId={projectId!}
      orgId={orgId!}
      account={account}
      sessionEnded={sessionEnded}
      setSessionEnded={setSessionEnded}
    />
  );
};

export const PamAccountAccessPage = () => {
  return (
    <>
      <Helmet>
        <title>Web Access | Infisical</title>
        <link rel="icon" href="/infisical.ico" />
      </Helmet>
      <PageContent />
    </>
  );
};
