import axios, { AxiosError } from "axios";
import https from "https";

import { BadRequestError } from "@app/lib/errors";
import { GatewayProxyProtocol } from "@app/lib/gateway/types";
import { withGatewayV2Proxy } from "@app/lib/gateway-v2/gateway-v2";
import { logger } from "@app/lib/logger";

import { verifyHostInputValidity } from "../../dynamic-secret/dynamic-secret-fns";
import { TGatewayV2ServiceFactory } from "../../gateway-v2/gateway-v2-service";
import { PamResource } from "../pam-resource-enums";
import {
  TPamResourceFactory,
  TPamResourceFactoryRotateAccountCredentials,
  TPamResourceFactoryValidateAccountCredentials,
  TPamResourceInternalMetadata
} from "../pam-resource-types";
import { TWebAppAccountCredentials, TWebAppResourceConnectionDetails } from "./web-app-resource-types";

const EXTERNAL_REQUEST_TIMEOUT = 10 * 1000;

export const executeWithGateway = async <T>(
  config: {
    connectionDetails: TWebAppResourceConnectionDetails;
    resourceType: PamResource;
    gatewayId: string;
  },
  gatewayV2Service: Pick<TGatewayV2ServiceFactory, "getPlatformConnectionDetailsByGatewayId">,
  operation: (baseUrl: string, httpsAgent: https.Agent) => Promise<T>
): Promise<T> => {
  const { connectionDetails, gatewayId } = config;
  const url = new URL(connectionDetails.url);
  const [targetHost] = await verifyHostInputValidity({ host: url.hostname, isGateway: true, isDynamicSecret: false });

  let targetPort: number;
  if (url.port) {
    targetPort = Number(url.port);
  } else if (url.protocol === "https:") {
    targetPort = 443;
  } else {
    targetPort = 80;
  }

  const platformConnectionDetails = await gatewayV2Service.getPlatformConnectionDetailsByGatewayId({
    gatewayId,
    targetHost,
    targetPort
  });
  if (!platformConnectionDetails) {
    throw new BadRequestError({ message: "Unable to connect to gateway, no platform connection details found" });
  }

  const httpsAgent = new https.Agent({
    ca: connectionDetails.sslCertificate,
    rejectUnauthorized: connectionDetails.sslRejectUnauthorized,
    servername: targetHost
  });

  return withGatewayV2Proxy(
    async (proxyPort) => {
      const protocol = url.protocol === "https:" ? "https" : "http";
      const baseUrl = `${protocol}://localhost:${proxyPort}`;
      return operation(baseUrl, httpsAgent);
    },
    {
      protocol: GatewayProxyProtocol.Tcp,
      relayHost: platformConnectionDetails.relayHost,
      gateway: platformConnectionDetails.gateway,
      relay: platformConnectionDetails.relay,
      httpsAgent
    }
  );
};

export const webAppResourceFactory: TPamResourceFactory<
  TWebAppResourceConnectionDetails,
  TWebAppAccountCredentials,
  TPamResourceInternalMetadata
> = (resourceType, connectionDetails, gatewayId, gatewayV2Service) => {
  const validateConnection = async () => {
    if (!gatewayId) {
      throw new BadRequestError({ message: "Gateway ID is required" });
    }
    try {
      await executeWithGateway(
        { connectionDetails, gatewayId, resourceType },
        gatewayV2Service,
        async (baseUrl, httpsAgent) => {
          try {
            await axios.get(baseUrl, {
              ...(httpsAgent ? { httpsAgent } : {}),
              signal: AbortSignal.timeout(EXTERNAL_REQUEST_TIMEOUT),
              timeout: EXTERNAL_REQUEST_TIMEOUT,
              // Don't follow redirects — a redirect response still means we reached the app
              maxRedirects: 0,
              validateStatus: (status) => status < 500
            });
          } catch (error) {
            if (error instanceof AxiosError) {
              // Any HTTP response (including 301/401/403) means the app is reachable
              if (error.response) {
                logger.info(
                  { status: error.response.status },
                  "[Web App Resource Factory] Web application connection validation succeeded"
                );
                return connectionDetails;
              }
              throw new BadRequestError({
                message: `Unable to connect to web application: ${error.message}`
              });
            }
            throw error;
          }

          logger.info("[Web App Resource Factory] Web application connection validation succeeded");
          return connectionDetails;
        }
      );
      return connectionDetails;
    } catch (error) {
      throw new BadRequestError({
        message: `Unable to validate connection to ${resourceType}: ${(error as Error).message || String(error)}`
      });
    }
  };

  const validateAccountCredentials: TPamResourceFactoryValidateAccountCredentials<TWebAppAccountCredentials> = async (
    credentials
  ) => {
    // Web app accounts have no credentials to validate in v1
    return credentials;
  };

  const rotateAccountCredentials: TPamResourceFactoryRotateAccountCredentials<TWebAppAccountCredentials> = async () => {
    throw new BadRequestError({
      message: `Unable to rotate account credentials for ${resourceType}: not implemented`
    });
  };

  const handleOverwritePreventionForCensoredValues = async (
    updatedAccountCredentials: TWebAppAccountCredentials,
    _currentCredentials: TWebAppAccountCredentials
  ) => {
    return updatedAccountCredentials;
  };

  return {
    validateConnection,
    validateAccountCredentials,
    rotateAccountCredentials,
    handleOverwritePreventionForCensoredValues
  };
};
