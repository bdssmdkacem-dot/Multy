import { withSupabase } from 'npm:@supabase/server@1'

const roles = new Set(['firm_admin', 'accountant', 'read_only'])
const defaultRedirect = 'https://bdssmdkacem-dot.github.io/Multy/auth.html'

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, { status })
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (request, ctx) => {
    if (request.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405)

    let input: unknown
    try {
      const body = await request.text()
      if (body.length > 8192) return json({ error: 'La requête dépasse la taille autorisée.' }, 413)
      input = JSON.parse(body)
    } catch {
      return json({ error: 'Corps JSON invalide.' }, 400)
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return json({ error: 'Données d’invitation invalides.' }, 400)
    }

    const { firm_id: firmId, email: rawEmail, role: requestedRole, display_name: rawName } = input as Record<string, unknown>
    if (typeof firmId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(firmId)) {
      return json({ error: 'Cabinet invalide.' }, 400)
    }
    if (typeof rawEmail !== 'string') return json({ error: 'Adresse e-mail invalide.' }, 400)
    const email = rawEmail.trim()
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: 'Adresse e-mail invalide.' }, 400)
    }
    const role = typeof requestedRole === 'string' ? requestedRole : 'read_only'
    if (!roles.has(role)) return json({ error: 'Rôle invalide.' }, 400)
    const displayName = typeof rawName === 'string' ? rawName.trim() : ''
    if (displayName.length > 100) return json({ error: 'Le nom ne peut pas dépasser 100 caractères.' }, 400)

    const actorId = ctx.userClaims?.sub
    if (typeof actorId !== 'string') return json({ error: 'Session invalide.' }, 401)
    const { data: membership, error: membershipError } = await ctx.supabase
      .from('firm_members')
      .select('role')
      .eq('firm_id', firmId)
      .eq('user_id', actorId)
      .maybeSingle()
    if (membershipError) return json({ error: 'Impossible de vérifier les droits du cabinet.' }, 503)
    if (membership?.role !== 'firm_admin') return json({ error: 'Droits administrateur requis.' }, 403)

    const redirectTo = Deno.env.get('MULTY_INVITE_REDIRECT_URL') || defaultRedirect
    const { data: invitation, error: inviteError } = await ctx.supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: displayName ? { display_name: displayName } : {}
    })
    if (inviteError || !invitation.user?.id) {
      return json({ error: 'Invitation impossible. Vérifiez l’adresse, le service e-mail et les invitations existantes.' }, 409)
    }

    const { error: membershipInsertError } = await ctx.supabaseAdmin.rpc('add_invited_firm_member', {
      p_firm_id: firmId,
      p_user_id: invitation.user.id,
      p_role: role,
      p_invited_by: actorId
    })
    if (membershipInsertError) {
      console.error('Invitation membership provisioning failed', {
        code: membershipInsertError.code || 'unknown',
        firmId
      })
      if (membershipInsertError.code === '23505') {
        return json({ error: 'Cette personne est déjà membre de ce cabinet. Un e-mail d’invitation a peut-être été envoyé.' }, 409)
      }
      return json({ error: 'Le lien a été envoyé, mais l’accès au cabinet n’a pas été enregistré. Contactez l’administrateur.' }, 500)
    }

    return json({ member_id: invitation.user.id, role }, 201)
  })
}
