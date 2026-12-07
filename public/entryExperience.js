import { DESTINATIONS, entryDestinations, groupDestinations } from './navigationDestinations.js';

// Presentation uses verified access metadata; it never creates a role or grant.
export function entryExperience(entry = {}) {
  const destinations = entryDestinations(entry);
  const find = (...ids) => destinations.find((item) => ids.includes(item.id)) ?? null;
  let kind, title, description, primaryDestination;
  if (entry.isPlatformOwner === true) {
    kind = 'owner';
    title = 'Platform operations';
    description = 'Manage the platform and its agencies. Enter an agency deliberately when you need to work within its services.';
    primaryDestination = DESTINATIONS.find((item) => item.id === 'owner');
  } else if (entry.membership?.role === 'admin') {
    kind = 'admin';
    title = 'Agency administration';
    description = 'Manage agency access, service settings, and policy. Your assigned casework and partner tasks remain separate.';
    primaryDestination = find('staff');
  } else if (entry.membership?.role === 'caseworker') {
    kind = 'staff';
    title = 'Casework and evidence';
    description = 'Open the cases and services assigned to you. Review evidence and complete the next action for the person you are helping.';
    primaryDestination = find('cases') ?? find('support');
  } else if (entry.partnerMemberships?.length > 0) {
    kind = 'partner';
    title = 'Partner services';
    description = 'Send authorized evidence to your agency and follow its review. Your account identifies you; your organization separately signs its submissions.';
    primaryDestination = find('partner');
  } else if (entry.residentAccount === true) {
    kind = 'resident';
    title = 'Your applications';
    description = 'Start an application or return to the applications you have linked to this agency. Each program keeps its own case and decision.';
    primaryDestination = DESTINATIONS.find((item) => item.id === 'resident-account');
  } else if (entry.personSignedIn === true) {
    kind = 'person';
    title = 'Your program cases';
    description = 'Return to the cases connected to your case access code, provide evidence, and follow agency review.';
    primaryDestination = find('person-cases');
  } else {
    kind = entry.clerkSignedIn === true ? 'unlinked' : 'visitor';
    title = entry.currentAgencyId ? 'Choose your service' : 'Choose your agency';
    description = entry.currentAgencyId
      ? 'You can apply without an account or choose account services. Staff and partner tools require their own agency access.'
      : 'Choose the agency that provides the service you need. Signing in does not by itself grant access to agency records.';
    primaryDestination = null;
  }
  return { kind, title, description, primaryDestination, destinations, groups: groupDestinations(destinations) };
}
