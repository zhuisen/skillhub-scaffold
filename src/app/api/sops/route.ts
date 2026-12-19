import { SOPS } from '@/lib/sops-registry'

export async function GET(): Promise<Response> {
  return Response.json({ sops: SOPS })
}
