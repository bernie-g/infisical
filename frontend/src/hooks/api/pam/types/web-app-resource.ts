import { PamResourceType } from "../enums";
import { TBasePamAccount } from "./base-account";
import { TBasePamResource } from "./base-resource";

export type TWebAppConnectionDetails = {
  url: string;
  sslRejectUnauthorized: boolean;
  sslCertificate?: string;
};

export type TWebAppCredentials = Record<string, never>;

// Resources
export type TWebAppResource = TBasePamResource & {
  resourceType: PamResourceType.WebApp;
} & {
  connectionDetails: TWebAppConnectionDetails;
  rotationAccountCredentials?: TWebAppCredentials | null;
};

// Accounts
export type TWebAppAccount = TBasePamAccount & {
  credentials: TWebAppCredentials;
};
