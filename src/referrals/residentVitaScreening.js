import { AppError } from '../errors.js';
import { createJawnVitaReferralSender, initializeVitaTestStore } from './jawnVitaReferralSender.js';
import { createJawnIeeReferralReceiver } from './jawnIeeReferralReceiver.js';
import { NOTICE_VERSION } from './vitaReferralContract.js';

export function createResidentVitaScreening({
  db, sourceDb, tenantId, jurisdictionCode, secret, clock, residentAccounts, isTestResident, screen,
}) {
  if (db === sourceDb) throw new TypeError('VITA and IEE must use separate stores.');
  initializeVitaTestStore(sourceDb, tenantId);
  const sender = createJawnVitaReferralSender({ db: sourceDb, tenantId, jurisdictionCode, secret, clock });
  const receiver = createJawnIeeReferralReceiver({
    db, tenantId, jurisdictionCode, secret, clock, verifyConsent: sender.consentIsActive, screen,
  });
  const available = async (clerkId) => Boolean(residentAccounts.account(clerkId)
    && await isTestResident(clerkId, tenantId)
    && residentAccounts.account(clerkId));
  const requireTestResident = async (clerkId) => {
    if (!await available(clerkId)) {
      throw new AppError(403, 'vita_test_resident_required', 'This screening exercise is available only to provisioned test residents of this agency.');
    }
  };
  const checkFields = (input, keys) => {
    if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))) {
      throw new AppError(400, 'vita_invalid_screening_request', 'Send only the requested screening action.');
    }
  };
  return Object.freeze({
    async read(clerkId, scope) {
      if (!await available(clerkId)) return { available: false };
      const { consent, notice, screeningId } = sender.read(clerkId, scope);
      return { available: true, consent, notice, result: screeningId ? receiver.read(screeningId) : null };
    },
    async grant(clerkId, input, scope) {
      checkFields(input, ['noticeVersion', 'confirmed']);
      if (input.noticeVersion !== NOTICE_VERSION || input.confirmed !== true) {
        throw new AppError(400, 'vita_consent_required', 'Review the current permission notice and explicitly agree before sharing.');
      }
      await requireTestResident(clerkId);
      return sender.grant(clerkId, scope);
    },
    async revoke(clerkId, consentId, input, scope) {
      checkFields(input, []);
      await requireTestResident(clerkId);
      return sender.revoke(clerkId, consentId, scope);
    },
    async run(clerkId, consentId, input, scope) {
      checkFields(input, []);
      await requireTestResident(clerkId);
      return receiver.receive(sender.issue(clerkId, consentId, scope));
    },
  });
}
