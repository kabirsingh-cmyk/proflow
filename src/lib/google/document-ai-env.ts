/** Document AI + Vercel WIF env — no JSON service-account keys. */

export type DocumentAiEnv = {
  projectId: string;
  projectNumber: string;
  serviceAccountEmail: string;
  workloadIdentityPoolId: string;
  workloadIdentityPoolProviderId: string;
  location: string;
  expenseProcessorId: string;
};

function trim(value: string | undefined): string | undefined {
  const next = value?.trim();
  return next || undefined;
}

export function getDocumentAiEnv(): DocumentAiEnv | null {
  const projectId = trim(process.env.GCP_PROJECT_ID);
  const projectNumber = trim(process.env.GCP_PROJECT_NUMBER);
  const serviceAccountEmail = trim(process.env.GCP_SERVICE_ACCOUNT_EMAIL);
  const workloadIdentityPoolId = trim(process.env.GCP_WORKLOAD_IDENTITY_POOL_ID);
  const workloadIdentityPoolProviderId = trim(
    process.env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID,
  );
  const location = trim(process.env.DOCUMENT_AI_LOCATION) || "us";
  const expenseProcessorId = trim(process.env.DOCUMENT_AI_EXPENSE_PROCESSOR_ID);

  if (
    !projectId ||
    !projectNumber ||
    !serviceAccountEmail ||
    !workloadIdentityPoolId ||
    !workloadIdentityPoolProviderId ||
    !expenseProcessorId
  ) {
    return null;
  }

  return {
    projectId,
    projectNumber,
    serviceAccountEmail,
    workloadIdentityPoolId,
    workloadIdentityPoolProviderId,
    location,
    expenseProcessorId,
  };
}

export function isDocumentAiConfigured(): boolean {
  return Boolean(getDocumentAiEnv());
}

export function documentAiProcessorName(env: DocumentAiEnv): string {
  return `projects/${env.projectId}/locations/${env.location}/processors/${env.expenseProcessorId}`;
}

export function documentAiAudience(env: DocumentAiEnv): string {
  return `//iam.googleapis.com/projects/${env.projectNumber}/locations/global/workloadIdentityPools/${env.workloadIdentityPoolId}/providers/${env.workloadIdentityPoolProviderId}`;
}
