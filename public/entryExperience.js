import { DESTINATIONS, entryDestinations, groupDestinations } from './navigationDestinations.js';

// Presentation uses verified access metadata; it never creates a role or grant.
export function entryExperience(entry = {}) {
  const destinations = entryDestinations(entry);
  const find = (...ids) => destinations.find((item) => ids.includes(item.id)) ?? null;
  let kind, title, description, primaryDestination;
  if (entry.isPlatformOwner === true) {
    kind = 'owner';
    title = 'Platform operations';
    description = 'Manage the platform and its agencies.';
    primaryDestination = DESTINATIONS.find((item) => item.id === 'owner');
  } else if (entry.membership?.role === 'admin') {
    kind = 'admin';
    title = 'Agency administration';
    description = 'Staff, settings and policy.';
    primaryDestination = find('staff');
  } else if (entry.membership?.role === 'caseworker') {
    kind = 'staff';
    title = 'Casework and evidence';
    description = 'Open your cases and see what is next.';
    primaryDestination = find('cases') ?? find('support');
  } else if (entry.partnerMemberships?.length > 0) {
    kind = 'partner';
    title = 'Partner services';
    description = 'Send records to your agency and see what it decides.';
    primaryDestination = find('partner');
  } else if (entry.residentAccount === true) {
    kind = 'resident';
    title = 'Your applications';
    description = 'Start an application, or go back to one.';
    primaryDestination = DESTINATIONS.find((item) => item.id === 'resident-account');
  } else if (entry.personSignedIn === true) {
    kind = 'person';
    title = 'Your program cases';
    description = 'See your case and send what the agency asked for.';
    primaryDestination = find('person-cases');
  } else {
    kind = entry.clerkSignedIn === true ? 'unlinked' : 'visitor';
    title = entry.currentAgencyId ? 'Choose your service' : 'Choose your agency';
    description = entry.currentAgencyId
      ? 'You can apply without an account.'
      : 'Pick the agency that helps you.';
    primaryDestination = null;
  }
  return { kind, title, description, primaryDestination, destinations, groups: groupDestinations(destinations) };
}
