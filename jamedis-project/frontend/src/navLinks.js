import {
  LayoutDashboard, Users, UserPlus, Search, Send, UserCog, ScrollText, Settings, Pill, MessageSquare, Building2, ShieldCheck, CalendarDays,
} from 'lucide-react';

// One list drives both the sidebar and the mobile menu.
//   roles   : only these roles see the link
//   admin   : only administrators (role "admin" or a doctor/pharmacist flagged as institution admin)
//   caps    : the institution must have this capability (pharmacies and clinics see different menus)
export const NAV_LINKS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true, notRoles: ['pharmacist', 'superadmin'] },
  { to: '/pharmacy', label: 'Pharmacy desk', icon: Pill, roles: ['pharmacist', 'staff'], caps: 'dispense', end: true },
  { to: '/patients', label: 'Patients', icon: Users, roles: ['doctor', 'nurse', 'staff'], caps: 'view_records' },
  { to: '/check-in', label: 'Verify / Find patient', icon: Search, roles: ['doctor', 'nurse', 'staff', 'pharmacist'] },
  { to: '/register-patient', label: 'Register new patient', icon: UserPlus, roles: ['pharmacist'] },
  { to: '/register-patientV2', label: 'Register new patient', icon: UserPlus, roles: ['doctor','nurse', 'staff'] },
  { to: '/schedule', label: 'Schedule', icon: CalendarDays, roles: ['doctor','nurse','staff','admin'], caps: 'view_records' },
  { to: '/referrals', label: 'Referrals', icon: Send, roles: ['doctor', 'nurse'], caps: 'refer' },
  { to: '/queries', label: 'Prescription queries', icon: MessageSquare, roles: ['doctor', 'nurse', 'pharmacist'], caps: 'message_prescriber' },
  { to: '/users', label: 'Users', icon: UserCog, admin: true },
  { to: '/audit', label: 'Audit log', icon: ScrollText, admin: true },
  { to: '/admin/institutions', label: 'Institution approvals', icon: Building2, roles: ['superadmin'] },
  { to: '/account', label: 'My account', icon: Settings },
];

export const linksForUser = (user) =>
  NAV_LINKS.filter((l) => {
    if (l.roles && !l.roles.includes(user.role)) return false;
    if (l.notRoles && l.notRoles.includes(user.role)) return false;
    if (l.admin && !user.is_admin) return false;
    if (l.caps && !(user.capabilities || []).includes(l.caps)) return false;
    return true;
  });

// Where each kind of user lands after signing in.
export const homeFor = (user) => (user.role === 'pharmacist' ? '/pharmacy' : user.is_superadmin ? '/admin/institutions' : '/');
