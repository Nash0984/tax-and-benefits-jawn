import { createInvitationDomainVerifierService } from './invitationDomainVerifierService.js';

const host = process.env.INVITATION_DOMAIN_VERIFIER_HOST ?? '127.0.0.1';
const port = Number(process.env.INVITATION_DOMAIN_VERIFIER_PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('INVITATION_DOMAIN_VERIFIER_PORT must be a number from 1 to 65535.');
}

createInvitationDomainVerifierService().listen(port, host, () => {
  console.log('The invitation domain verifier is listening.');
});
