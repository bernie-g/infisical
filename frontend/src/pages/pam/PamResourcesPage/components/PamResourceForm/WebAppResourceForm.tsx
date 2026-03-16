import { Controller, FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { faQuestionCircle } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { z } from "zod";

import { Button, FormControl, Input, ModalClose, Switch, TextArea, Tooltip } from "@app/components/v2";
import { PamResourceType, TWebAppResource } from "@app/hooks/api/pam";

import { GenericResourceFields, genericResourceFieldsSchema } from "./GenericResourceFields";
import { MetadataFields } from "./MetadataFields";

type Props = {
  resource?: TWebAppResource;
  onSubmit: (formData: FormData) => Promise<void>;
};

const WebAppConnectionDetailsSchema = z.object({
  url: z.string().url("Must be a valid URL").trim().max(500),
  sslRejectUnauthorized: z.boolean(),
  sslCertificate: z.string().trim().max(10000).optional()
});

const formSchema = genericResourceFieldsSchema.extend({
  resourceType: z.literal(PamResourceType.WebApp),
  connectionDetails: WebAppConnectionDetailsSchema
});

type FormData = z.infer<typeof formSchema>;

export const WebAppResourceForm = ({ resource, onSubmit }: Props) => {
  const isUpdate = Boolean(resource);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: resource ?? {
      resourceType: PamResourceType.WebApp,
      connectionDetails: {
        url: "",
        sslRejectUnauthorized: true,
        sslCertificate: undefined
      }
    }
  });

  const {
    control,
    handleSubmit,
    formState: { isSubmitting, isDirty }
  } = form;

  return (
    <FormProvider {...form}>
      <form onSubmit={handleSubmit(onSubmit)}>
        <GenericResourceFields />
        <div className="mb-4 rounded-sm border border-mineshaft-600 bg-mineshaft-700/70 p-3">
          <div className="mt-[0.675rem] flex flex-col gap-4">
            <Controller
              name="connectionDetails.url"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <FormControl
                  errorText={error?.message}
                  isError={Boolean(error?.message)}
                  label="Application URL"
                >
                  <Input placeholder="https://grafana.internal.corp.com" {...field} />
                </FormControl>
              )}
            />
            <Controller
              name="connectionDetails.sslCertificate"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <FormControl
                  errorText={error?.message}
                  isError={Boolean(error?.message)}
                  label="CA Certificate"
                  isOptional
                >
                  <TextArea
                    className="h-14 resize-none!"
                    {...field}
                    placeholder="-----BEGIN CERTIFICATE-----..."
                  />
                </FormControl>
              )}
            />
            <Controller
              name="connectionDetails.sslRejectUnauthorized"
              control={control}
              render={({ field: { value, onChange }, fieldState: { error } }) => (
                <FormControl isError={Boolean(error?.message)} errorText={error?.message}>
                  <Switch
                    className="bg-mineshaft-400/50 shadow-inner data-[state=checked]:bg-green/80"
                    id="ssl-reject-unauthorized"
                    thumbClassName="bg-mineshaft-800"
                    isChecked={value}
                    onCheckedChange={onChange}
                  >
                    <p className="w-38">
                      Reject Unauthorized
                      <Tooltip
                        className="max-w-md"
                        content={
                          <p>
                            If enabled, Infisical will only connect to the application if it has a
                            valid, trusted SSL certificate.
                          </p>
                        }
                      >
                        <FontAwesomeIcon icon={faQuestionCircle} size="sm" className="ml-1" />
                      </Tooltip>
                    </p>
                  </Switch>
                </FormControl>
              )}
            />
          </div>
        </div>
        <MetadataFields />
        <div className="mt-6 flex items-center">
          <Button
            className="mr-4"
            size="sm"
            type="submit"
            colorSchema="secondary"
            isLoading={isSubmitting}
            isDisabled={isSubmitting || !isDirty}
          >
            {isUpdate ? "Update Details" : "Create Resource"}
          </Button>
          <ModalClose asChild>
            <Button colorSchema="secondary" variant="plain">
              Cancel
            </Button>
          </ModalClose>
        </div>
      </form>
    </FormProvider>
  );
};
