import React, { useEffect, useState } from 'react';
import { X, ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';

interface OnboardingStep {
  title: string;
  description: string;
  highlight: string;
}

const ROLE_STEPS: Record<'student' | 'teacher' | 'admin', OnboardingStep[]> = {
  student: [
    {
      title: 'Join Any Live Class in Seconds',
      description:
        'Enter the 6-digit Join Code from your teacher or scan the QR code to enter your private Learning Compass.',
      highlight: 'Works alongside Zoom, Google Meet, Teams, or any coaching portal.',
    },
    {
      title: 'Tap "I\'m Lost" Without Speaking Up',
      description:
        'If a concept moves too fast, tap "I\'m Lost" privately. You\'ll get calm help offers (60s Recap, Worked Example, or Quick Hint) without exposing your name.',
      highlight: 'Your teacher only sees anonymous class-level patterns (5+ students).',
    },
    {
      title: 'You Control Your Privacy',
      description:
        'Camera-free mode is always supported. If you opt into on-device camera cues, raw video never leaves your browser—only 10-second scalar summaries are sent.',
      highlight: 'Visit My Privacy anytime to inspect or delete your session data.',
    },
  ],
  teacher: [
    {
      title: 'Launch a Live Session in Under 2 Minutes',
      description:
        'Create a session in Teacher Studio to get a unique 6-digit Join Code and QR code you can paste directly into Zoom, Meet, or coaching chat.',
      highlight: 'Students join from any browser or mobile device—no app install required.',
    },
    {
      title: 'Read the Live Lost-Moment Map',
      description:
        'See exactly which minute and concept caused confusion across the class, backed by a strict 5-student privacy threshold.',
      highlight: 'Use the 1-click "Do Next" action card to address the exact gap.',
    },
    {
      title: 'Broadcast 20-Second Micro-Checks',
      description:
        'Launch instant 20-second polls to verify understanding and export aggregate PDF/CSV class reports after the lecture.',
      highlight: 'Zero individual surveillance—100% focused on teaching clarity.',
    },
  ],
  admin: [
    {
      title: 'Monitor Live Institutional Health',
      description:
        'Track real-time FastAPI server, database, and SSE stream health across all active classrooms.',
      highlight: 'Built for multi-tenant college and EdTech deployments.',
    },
    {
      title: 'Manage Sessions & Role Access',
      description:
        'Oversee active lectures, verify role-separated access, and configure LTI 1.3 / EdTech integrations.',
      highlight: 'Strict separation ensures admins never view private student notes.',
    },
    {
      title: 'Audit Subgroup Fairness & Calibration',
      description:
        'Review calibration parity across devices, lighting conditions, and camera-on vs. camera-free sessions.',
      highlight: 'Aligned with India DPDP Act 2023 and EU AI Act safeguards.',
    },
  ],
};

interface OnboardingTourProps {
  role: 'student' | 'teacher' | 'admin';
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({ role }) => {
  const storageKey = `engageai_onboarding_done_${role}`;
  const [visible, setVisible] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    try {
      const done = localStorage.getItem(storageKey);
      if (!done) {
        setVisible(true);
        setStepIndex(0);
      }
    } catch {
      // Ignore storage errors
    }
  }, [storageKey]);

  if (!visible) return null;

  const steps = ROLE_STEPS[role] || ROLE_STEPS.student;
  const current = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;

  const handleClose = () => {
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage errors
    }
    setVisible(false);
  };

  const handleNext = () => {
    if (isLast) {
      handleClose();
    } else {
      setStepIndex((prev) => prev + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            <Sparkles className="h-3.5 w-3.5" />
            60-Second {role.charAt(0).toUpperCase() + role.slice(1)} Tour ({stepIndex + 1}/{steps.length})
          </span>
          <button
            onClick={handleClose}
            aria-label="Skip onboarding tour"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="text-lg font-bold text-slate-900 mb-2">{current.title}</h3>
        <p className="text-sm text-slate-600 leading-relaxed mb-3">{current.description}</p>
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-700 mb-5">
          {current.highlight}
        </div>

        <div className="flex items-center justify-between">
          <button
            onClick={handleClose}
            className="text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            Skip tour
          </button>
          <button
            onClick={handleNext}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
          >
            {isLast ? (
              <>
                Get Started <CheckCircle2 className="h-4 w-4" />
              </>
            ) : (
              <>
                Next <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
