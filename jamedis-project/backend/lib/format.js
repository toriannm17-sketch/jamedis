// Shape of the user object the frontend receives after sign-in (and from GET /api/auth/me).
const formatUser = (u) => ({
  id: u.id,
  institution_id: u.institution_id,
  institution_name: u.institution_name,
  institution_type: u.institution_type,
  capabilities: u.capabilities || [],
  role: u.role,
  is_admin: Boolean(u.is_admin),
  is_superadmin: Boolean(u.is_superadmin),
  license_number: u.license_number || null,
  email: u.email,
  first_name: u.first_name,
  last_name: u.last_name,
  name: `${u.first_name} ${u.last_name}`,
});

// Which staff roles each kind of institution may have.
const ROLES_BY_INSTITUTION = {
  pharmacy: ['admin', 'pharmacist', 'staff'],
  default: ['admin', 'doctor', 'nurse', 'staff'],
};
const rolesFor = (institutionType) => ROLES_BY_INSTITUTION[institutionType] || ROLES_BY_INSTITUTION.default;

// What each kind of institution is allowed to do. New institution types (dentist, radiology...)
// only need a new entry here next semester.
const CAPABILITIES = {
  pharmacy: ['check_in', 'view_prescriptions', 'dispense', 'message_prescriber'],
  default: ['check_in', 'view_records', 'prescribe', 'write_notes', 'refer', 'message_prescriber'],
};
const capabilitiesFor = (institutionType) => CAPABILITIES[institutionType] || CAPABILITIES.default;

module.exports = { formatUser, rolesFor, capabilitiesFor };
