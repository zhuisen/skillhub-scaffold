export async function GET(): Promise<Response> {
  return Response.json({ version: process.env.NEXT_PUBLIC_APP_VERSION ?? '3.9.80' })
}
