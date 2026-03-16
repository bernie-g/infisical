import { z } from "zod";

import { PamResource } from "../pam-resource-enums";
import {
  BaseCreateGatewayPamResourceSchema,
  BaseCreatePamAccountSchema,
  BasePamAccountSchema,
  BasePamAccountSchemaWithResource,
  BasePamResourceSchema,
  BaseUpdateGatewayPamResourceSchema,
  BaseUpdatePamAccountSchema
} from "../pam-resource-schemas";

export const BaseWebAppResourceSchema = BasePamResourceSchema.extend({
  resourceType: z.literal(PamResource.WebApp)
});

export const WebAppResourceListItemSchema = z.object({
  name: z.literal("Web Application"),
  resource: z.literal(PamResource.WebApp)
});

export const WebAppResourceConnectionDetailsSchema = z.object({
  url: z.string().url().trim().max(500),
  sslRejectUnauthorized: z.boolean(),
  sslCertificate: z
    .string()
    .trim()
    .transform((value) => value || undefined)
    .optional()
});

export const WebAppAccountCredentialsSchema = z.object({});

export const WebAppResourceSchema = BaseWebAppResourceSchema.extend({
  connectionDetails: WebAppResourceConnectionDetailsSchema,
  rotationAccountCredentials: WebAppAccountCredentialsSchema.nullable().optional()
});

export const SanitizedWebAppResourceSchema = BaseWebAppResourceSchema.extend({
  connectionDetails: WebAppResourceConnectionDetailsSchema,
  rotationAccountCredentials: WebAppAccountCredentialsSchema.nullable().optional()
});

export const CreateWebAppResourceSchema = BaseCreateGatewayPamResourceSchema.extend({
  connectionDetails: WebAppResourceConnectionDetailsSchema
});

export const UpdateWebAppResourceSchema = BaseUpdateGatewayPamResourceSchema.extend({
  connectionDetails: WebAppResourceConnectionDetailsSchema.optional()
});

// Accounts
export const WebAppAccountSchema = BasePamAccountSchema.extend({
  credentials: WebAppAccountCredentialsSchema
});

export const CreateWebAppAccountSchema = BaseCreatePamAccountSchema.extend({
  credentials: WebAppAccountCredentialsSchema
});

export const UpdateWebAppAccountSchema = BaseUpdatePamAccountSchema.extend({
  credentials: WebAppAccountCredentialsSchema.optional()
});

export const SanitizedWebAppAccountWithResourceSchema = BasePamAccountSchemaWithResource.extend({
  resourceType: z.literal(PamResource.WebApp),
  credentials: WebAppAccountCredentialsSchema
});

// Sessions
export const WebAppSessionCredentialsSchema = WebAppResourceConnectionDetailsSchema.and(
  WebAppAccountCredentialsSchema
);
