import { useState, useCallback } from 'react';
import { Routes, Route, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import Home from './pages/Home.jsx';
import RegisterInstitution from './pages/RegisterInstitution.jsx';
import PatientPortal from './pages/PatientPortal.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Patients from './pages/Patients.jsx';
import PatientDetail from './pages/PatientDetail.jsx';
import CheckIn from './pages/CheckIn.jsx';
import RegisterPatient from './pages/RegisterPatient.jsx';
import Referrals from './pages/Referrals.jsx';
import Users from './pages/Users.jsx';
import AuditLog from './pages/AuditLog.jsx';
import Account from './pages/Account.jsx';
import PharmacyDashboard from './pages/PharmacyDashboard.jsx';
import PharmacyPatient from './pages/PharmacyPatient.jsx';
import Queries from './pages/Queries.jsx';
import InstitutionApprovals from './pages/InstitutionApprovals.jsx';
import PortalLogin from './pages/PortalLogin.jsx';
import PortalRegister from './pages/PortalRegister.jsx';
import PortalHome from './pages/PortalHome.jsx';
import Sidebar from './components/Sidebar.jsx';
import Navbar from './components/Navbar.jsx';
import RegisterPatientV2 from './pages/RegisterPatientV2.jsx';
import Schedule from './pages/Schedule.jsx';
import { homeFor } from './navLinks.js';
import { STAFF_KEY, PATIENT_KEY, readSession, writeSession, clearSession } from './api.js';

// Layout for everything a signed-in staff member sees.
function StaffLayout({ session, onLogout }) {
  const location = useLocation();
  // Signed-out visitors see the public Home page at "/"; any other staff page sends them to sign in.
  if (!session) return location.pathname === '/' ? <Home /> : <Navigate to="/login" replace />;
  return (
    <div className="flex min-h-screen">
      <Sidebar user={session.user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Navbar user={session.user} onLogout={onLogout} />
        <main className="flex-1 px-4 py-8 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

// Hides a page from roles that must not use it. (The API enforces the same rules, this just avoids dead ends.)
function Guard({ user, roles, admin, caps, children }) {
  const allowed =
    (!roles || roles.includes(user.role)) &&
    (!admin || user.is_admin) &&
    (!caps || (user.capabilities || []).includes(caps));
  return allowed ? children : <Navigate to={homeFor(user)} replace />;
}

export default function App() {
  const navigate = useNavigate();
  const [session, setSession] = useState(() => readSession(STAFF_KEY));
  const [patientSession, setPatientSession] = useState(() => readSession(PATIENT_KEY));

  const handleLogin = useCallback((data) => {
    writeSession(STAFF_KEY, data);
    setSession(data);
    navigate(homeFor(data.user), { replace: true });
  }, [navigate]);

  const handleLogout = useCallback(() => {
    clearSession(STAFF_KEY);
    setSession(null);
    navigate('/login', { replace: true });
  }, [navigate]);

  const handlePatientLogin = useCallback((data) => {
    writeSession(PATIENT_KEY, data);
    setPatientSession(data);
    navigate('/portal', { replace: true });
  }, [navigate]);

  const handlePatientLogout = useCallback(() => {
    clearSession(PATIENT_KEY);
    setPatientSession(null);
    navigate('/portal/login', { replace: true });
  }, [navigate]);

  const user = session?.user;
  const G = (props) => <Guard user={user} {...props} />;

  return (
    <Routes>
      {/* Staff: public pages */}
      <Route path="/login" element={session ? <Navigate to={homeFor(user)} replace /> : <Login onLogin={handleLogin} />} />
      <Route path="/signup" element={session ? <Navigate to={homeFor(user)} replace /> : <Signup />} />

      {/* Public pages */}
      <Route path="/register-institution" element={<RegisterInstitution />} />
      <Route path="/patient-portal" element={<PatientPortal />} />

      {/* Patient portal */}
      <Route path="/portal/login" element={patientSession ? <Navigate to="/portal" replace /> : <PortalLogin onLogin={handlePatientLogin} />} />
      <Route path="/portal/register" element={<PortalRegister />} />
      <Route path="/portal" element={patientSession ? <PortalHome patient={patientSession.patient} onLogout={handlePatientLogout} /> : <Navigate to="/portal/login" replace />} />

      {/* Staff: signed-in pages */}
      <Route element={<StaffLayout session={session} onLogout={handleLogout} />}>
        <Route path="/" element={user && ['pharmacist', 'superadmin'].includes(user.role) ? <Navigate to={homeFor(user)} replace /> : <Dashboard user={user} />} />

        <Route path="/patients" element={<G roles={['doctor', 'nurse', 'staff']} caps="view_records"><Patients /></G>} />
        <Route path="/patients/:id" element={<G roles={['doctor', 'nurse', 'staff']} caps="view_records"><PatientDetail user={user} /></G>} />
        <Route path="/check-in" element={<G roles={['doctor', 'nurse', 'staff', 'pharmacist']}><CheckIn /></G>} />
        <Route path="/register-patient" element={<G roles={['pharmacist']}><RegisterPatient /></G>} />
        <Route path="/register-patientV2" element={<G roles={['doctor','nurse', 'staff', 'pharmacist']}><RegisterPatientV2 /></G>} />
        <Route path="/referrals" element={<G roles={['doctor', 'nurse']} caps="refer"><Referrals user={user} /></G>} />
        <Route path="/schedule" element={<G roles={['doctor','nurse','staff','admin']}><Schedule /></G>} />

        <Route path="/pharmacy" element={<G roles={['pharmacist', 'staff']} caps="dispense"><PharmacyDashboard user={user} /></G>} />
        <Route path="/pharmacy/patients/:id" element={<G roles={['pharmacist', 'staff']} caps="dispense"><PharmacyPatient user={user} /></G>} />
        <Route path="/queries" element={<G roles={['doctor', 'nurse', 'pharmacist']} caps="message_prescriber"><Queries /></G>} />
        <Route path="/queries/:id" element={<G roles={['doctor', 'nurse', 'pharmacist']} caps="message_prescriber"><Queries /></G>} />

        <Route path="/users" element={<G admin><Users user={user} /></G>} />
        <Route path="/audit" element={<G admin><AuditLog /></G>} />
        <Route path="/admin/institutions" element={<G roles={['superadmin']}><InstitutionApprovals /></G>} />
        <Route path="/account" element={<Account user={user} />} />
      </Route>

      <Route path="*" element={<Navigate to={session ? homeFor(user) : '/login'} replace />} />
    </Routes>
  );
}
