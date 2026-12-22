import React, { useState, useCallback } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { Layout } from './components/Layout.tsx';
import { LoginIntroOverlay } from './components/LoginIntroOverlay.tsx';
import { AuthShell, GoogleRoleSelectionScreen } from './pages/AuthPages.tsx';
import { RecruiterDashboard, AdminDashboard, CandidateDashboard } from './pages/DashboardPages.tsx';
import { JobsListPage, CreateJobPage, JdAnalysisPage } from './pages/JobsPages.tsx';
import { ResumeUploadPage, ResumeHistoryPage } from './pages/ResumesPages.tsx';
import { CandidatesListPage, CandidateProfilePage } from './pages/CandidatesPages.tsx';
import {
  MatchingResultsPage,
  CandidateComparisonPage,
  ShortlistedPage,
} from './pages/MatchingPages.tsx';
import {
  InterviewsPage,
  AnalyticsPage,
  UsersManagementPage,
  SettingsPage,
} from './pages/OperationsPages.tsx';
import {
  JobDiscoveryPage,
  AiRecommendationsPage,
  ApplicationTrackerPage,
} from './pages/CareerPages.tsx';
import {
  ResumeTailoringPage,
  CareerGapAnalyzerPage,
  InternshipsPage,
  MarketIntelligencePage,
} from './pages/CareerToolsPages.tsx';
import type { PageRoute } from './types.ts';

function WorkspaceRouter() {
  const { user, loginIntroId, clearLoginIntro } = useAuth();
  const [route, setRoute] = useState<PageRoute>('login');
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [compareIds, setCompareIds] = useState<number[]>([]);

  const handleToggleCompare = useCallback((id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }, []);

  if (!user) {
    const authRoute =
      route === 'register' || route === 'forgot-password' ? route : 'login';
    return <AuthShell route={authRoute} onNavigate={setRoute} />;
  }

  if (user.needsRoleSelection) {
    return <GoogleRoleSelectionScreen onNavigate={setRoute} />;
  }

  const effectiveRoute: PageRoute =
    route === 'login' || route === 'register' || route === 'forgot-password'
      ? user.role === 'admin'
        ? 'admin-dashboard'
        : user.role === 'candidate'
          ? 'candidate-dashboard'
          : 'dashboard'
      : route;

  const renderPage = () => {
    switch (effectiveRoute) {
      case 'admin-dashboard':
        return <AdminDashboard onNavigate={setRoute} onSelectJob={setSelectedJobId} />;
      case 'candidate-dashboard':
        return <CandidateDashboard onNavigate={setRoute} />;
      case 'dashboard':
        return <RecruiterDashboard onNavigate={setRoute} onSelectJob={setSelectedJobId} />;
      case 'jobs':
        return <JobsListPage onNavigate={setRoute} onSelectJob={setSelectedJobId} />;
      case 'create-job':
        return <CreateJobPage onNavigate={setRoute} onSelectJob={setSelectedJobId} />;
      case 'jd-analysis':
        return <JdAnalysisPage />;
      case 'resume-upload':
        return <ResumeUploadPage onNavigate={setRoute} />;
      case 'resume-history':
        return (
          <ResumeHistoryPage
            onNavigate={setRoute}
            onSelectCandidate={setSelectedCandidateId}
          />
        );
      case 'candidates':
        return (
          <CandidatesListPage
            onNavigate={setRoute}
            onSelectCandidate={setSelectedCandidateId}
          />
        );
      case 'candidate-profile':
        return (
          <CandidateProfilePage
            candidateId={selectedCandidateId}
            onNavigate={setRoute}
          />
        );
      case 'matching-results':
        return (
          <MatchingResultsPage
            selectedJobId={selectedJobId}
            onSelectJob={setSelectedJobId}
            onSelectCandidate={setSelectedCandidateId}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            onNavigate={setRoute}
          />
        );
      case 'candidate-comparison':
        return (
          <CandidateComparisonPage
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            selectedJobId={selectedJobId}
            onNavigate={setRoute}
          />
        );
      case 'shortlisted':
        return (
          <ShortlistedPage
            onSelectCandidate={setSelectedCandidateId}
            onNavigate={setRoute}
          />
        );
      case 'interviews':
        return <InterviewsPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'users':
        return <UsersManagementPage />;
      case 'settings':
        return <SettingsPage />;
      case 'job-discovery':
        return <JobDiscoveryPage onNavigate={setRoute} />;
      case 'ai-recommendations':
        return <AiRecommendationsPage onNavigate={setRoute} />;
      case 'application-tracker':
        return <ApplicationTrackerPage />;
      case 'resume-tailoring':
        return <ResumeTailoringPage onNavigate={setRoute} />;
      case 'career-gap':
        return <CareerGapAnalyzerPage onNavigate={setRoute} />;
      case 'internships':
        return <InternshipsPage onNavigate={setRoute} />;
      case 'market-intelligence':
        return <MarketIntelligencePage />;
      default:
        return <RecruiterDashboard onNavigate={setRoute} onSelectJob={setSelectedJobId} />;
    }
  };

  return (
    <>
      <Layout route={effectiveRoute} onNavigate={setRoute}>
        {renderPage()}
      </Layout>
      {loginIntroId > 0 && (
        <LoginIntroOverlay
          key={loginIntroId}
          role={user.role}
          onComplete={clearLoginIntro}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceRouter />
      </AuthProvider>
    </ToastProvider>
  );
}
