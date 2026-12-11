export async function apiError(res: Response | null) {
  const body = await res?.json().catch(() => null);

  return (body?.error as string | undefined) ?? "Something went wrong, try again";
}
