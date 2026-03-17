import { z } from "zod";

import { PamSessionsSchema } from "@app/db/schemas";
import { EventType } from "@app/ee/services/audit-log/audit-log-types";
import { KubernetesSessionCredentialsSchema } from "@app/ee/services/pam-resource/kubernetes/kubernetes-resource-schemas";
import { MySQLSessionCredentialsSchema } from "@app/ee/services/pam-resource/mysql/mysql-resource-schemas";
import { PostgresSessionCredentialsSchema } from "@app/ee/services/pam-resource/postgres/postgres-resource-schemas";
import { RedisSessionCredentialsSchema } from "@app/ee/services/pam-resource/redis/redis-resource-schemas";
import { SSHSessionCredentialsSchema } from "@app/ee/services/pam-resource/ssh/ssh-resource-schemas";
import { WebAppSessionCredentialsSchema } from "@app/ee/services/pam-resource/web-app/web-app-resource-schemas";
import {
  HttpEventSchema,
  PamSessionCommandLogSchema,
  SanitizedSessionSchema,
  TerminalEventSchema
} from "@app/ee/services/pam-session/pam-session-schemas";
import { readLimit, writeLimit } from "@app/server/config/rateLimiter";
import { verifyAuth } from "@app/server/plugins/auth/verify-auth";
import { AuthMode } from "@app/services/auth/auth-type";

const SessionCredentialsSchema = z.union([
  SSHSessionCredentialsSchema,
  PostgresSessionCredentialsSchema,
  MySQLSessionCredentialsSchema,
  KubernetesSessionCredentialsSchema,
  RedisSessionCredentialsSchema,
  WebAppSessionCredentialsSchema
]);

const PAM_SESSION_REPLAY_TRACE_BODY_LIMIT = 100 * 1024 * 1024;

export const registerPamSessionRouter = async (server: FastifyZodProvider) => {
  server.addContentTypeParser("application/zip", { parseAs: "buffer" }, (_, body, done) => {
    done(null, body);
  });
  server.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_, body, done) => {
    done(null, body);
  });

  // Meant to be hit solely by gateway identities
  server.route({
    method: "GET",
    url: "/:sessionId/credentials",
    config: {
      rateLimit: readLimit
    },
    schema: {
      description: "Get PAM session credentials and start session",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      response: {
        200: z.object({
          credentials: SessionCredentialsSchema
        })
      }
    },
    onRequest: verifyAuth([AuthMode.IDENTITY_ACCESS_TOKEN]),
    handler: async (req) => {
      const { credentials, projectId, account, sessionStarted } =
        await server.services.pamAccount.getSessionCredentials(req.params.sessionId, req.permission);

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId,
        event: {
          type: EventType.PAM_SESSION_CREDENTIALS_GET,
          metadata: {
            sessionId: req.params.sessionId,
            accountName: account.name
          }
        }
      });

      if (sessionStarted) {
        await server.services.auditLog.createAuditLog({
          ...req.auditLogInfo,
          orgId: req.permission.orgId,
          projectId,
          event: {
            type: EventType.PAM_SESSION_START,
            metadata: {
              sessionId: req.params.sessionId,
              accountName: account.name
            }
          }
        });
      }

      return { credentials: credentials as z.infer<typeof SessionCredentialsSchema> };
    }
  });

  // Meant to be hit solely by gateway identities
  server.route({
    method: "POST",
    url: "/:sessionId/logs",
    config: {
      rateLimit: writeLimit
    },
    schema: {
      description: "Update PAM session logs",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      body: z.object({
        logs: z.array(z.union([PamSessionCommandLogSchema, TerminalEventSchema, HttpEventSchema]))
      }),
      response: {
        200: z.object({
          session: PamSessionsSchema.omit({
            encryptedLogsBlob: true,
            encryptedReplayTraceBlob: true
          })
        })
      }
    },
    onRequest: verifyAuth([AuthMode.IDENTITY_ACCESS_TOKEN]),
    handler: async (req) => {
      const { session, projectId } = await server.services.pamSession.updateLogsById(
        {
          sessionId: req.params.sessionId,
          logs: req.body.logs
        },
        req.permission
      );

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId,
        event: {
          type: EventType.PAM_SESSION_LOGS_UPDATE,
          metadata: {
            sessionId: req.params.sessionId,
            accountName: session.accountName
          }
        }
      });

      return { session };
    }
  });

  server.route({
    method: "POST",
    url: "/:sessionId/replay-trace",
    config: {
      rateLimit: writeLimit
    },
    bodyLimit: PAM_SESSION_REPLAY_TRACE_BODY_LIMIT,
    schema: {
      description: "Upload PAM session replay trace",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      consumes: ["application/octet-stream"],
      body: z.instanceof(Buffer),
      response: {
        200: z.object({
          session: PamSessionsSchema.omit({
            encryptedLogsBlob: true,
            encryptedReplayTraceBlob: true
          })
        })
      }
    },
    onRequest: verifyAuth([AuthMode.IDENTITY_ACCESS_TOKEN]),
    handler: async (req) => {
      const { session, projectId } = await server.services.pamSession.updateReplayTraceById(
        {
          sessionId: req.params.sessionId,
          trace: req.body
        },
        req.permission
      );

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId,
        event: {
          type: EventType.PAM_SESSION_LOGS_UPDATE,
          metadata: {
            sessionId: req.params.sessionId,
            accountName: session.accountName
          }
        }
      });

      return { session };
    }
  });

  // Meant to be hit solely by gateway identities
  server.route({
    method: "POST",
    url: "/:sessionId/end",
    config: {
      rateLimit: writeLimit
    },
    schema: {
      description: "End PAM session",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      response: {
        200: z.object({
          session: PamSessionsSchema.omit({
            encryptedLogsBlob: true,
            encryptedReplayTraceBlob: true
          })
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT, AuthMode.IDENTITY_ACCESS_TOKEN]),
    handler: async (req) => {
      const { session, projectId } = await server.services.pamSession.endSessionById(
        req.params.sessionId,
        req.permission
      );

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId,
        event: {
          type: EventType.PAM_SESSION_END,
          metadata: {
            sessionId: req.params.sessionId,
            accountName: session.accountName
          }
        }
      });

      return { session };
    }
  });

  server.route({
    method: "GET",
    url: "/:sessionId",
    config: {
      rateLimit: readLimit
    },
    schema: {
      description: "Get PAM session",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      response: {
        200: z.object({
          session: SanitizedSessionSchema
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      const response = await server.services.pamSession.getById(req.params.sessionId, req.permission);

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId: response.session.projectId,
        event: {
          type: EventType.PAM_SESSION_GET,
          metadata: {
            sessionId: req.params.sessionId
          }
        }
      });

      return response;
    }
  });

  server.route({
    method: "GET",
    url: "/:sessionId/replay-trace",
    config: {
      rateLimit: readLimit
    },
    schema: {
      description: "Get PAM session replay trace",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      response: {
        200: z.instanceof(Buffer)
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req, res) => {
      const { trace, projectId } = await server.services.pamSession.getReplayTraceById(
        req.params.sessionId,
        req.permission
      );

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId,
        event: {
          type: EventType.PAM_SESSION_GET,
          metadata: {
            sessionId: req.params.sessionId
          }
        }
      });

      res.header("Content-Type", "application/json");
      res.header("Content-Disposition", `inline; filename=\"pam-session-${req.params.sessionId}-replay.json\"`);

      return trace;
    }
  });

  server.route({
    method: "GET",
    url: "/",
    config: {
      rateLimit: readLimit
    },
    schema: {
      description: "List PAM sessions",
      querystring: z.object({
        projectId: z.string().uuid()
      }),
      response: {
        200: z.object({
          sessions: SanitizedSessionSchema.array()
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      const response = await server.services.pamSession.list(req.query.projectId, req.permission);

      await server.services.auditLog.createAuditLog({
        ...req.auditLogInfo,
        orgId: req.permission.orgId,
        projectId: req.query.projectId,
        event: {
          type: EventType.PAM_SESSION_LIST,
          metadata: {
            count: response.sessions.length
          }
        }
      });

      return response;
    }
  });
};
