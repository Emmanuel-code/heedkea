export type ConditionType =
  | "type1_diabetes"
  | "type2_diabetes"
  | "hypertension"
  | "hypotension"
  | "other";

export interface ConditionConfig {
  id: ConditionType;
  label: string;
  shortLabel: string;
  tagline: string;
  description: string;
  icon: string;
  primaryMetric: "glucose" | "blood_pressure" | "custom";
  accentColor: string;
  gradientColors: [string, string];
  features: {
    glucoseTracking: boolean;
    insulinTracking: boolean;
    bpTracking: boolean;
    carbCounting: boolean;
    weightTracking: boolean;
    symptomTracking: boolean;
    a1cTracking: boolean;
  };
  dashboardCards: Array<
    | "glucose_hero"
    | "bp_hero"
    | "risk_prediction"
    | "insulin_reminder"
    | "medication_adherence"
    | "a1c_tracker"
    | "daily_stats"
    | "symptom_log"
    | "hydration"
    | "quick_actions"
    | "recent_readings"
  >;
  alertThresholds: {
    glucoseLow?: number;
    glucoseHigh?: number;
    bpSystolicHigh?: number;
    bpDiastolicHigh?: number;
    bpSystolicLow?: number;
    bpDiastolicLow?: number;
  };
  quickActions: Array<{
    label: string;
    icon: string;
    route: string;
    color: string;
  }>;
  setupQuestions: SetupQuestion[];
}

export type QuestionType =
  | "single_choice"
  | "multiple_choice"
  | "number_input"
  | "text_input"
  | "year_picker"
  | "slider";

export interface SetupQuestion {
  id: string;
  question: string;
  subtitle?: string;
  type: QuestionType;
  key: string;
  options?: Array<{ value: string; label: string; subtitle?: string; icon?: string }>;
  unit?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  required?: boolean;
}

export const CONDITIONS: ConditionConfig[] = [
  {
    id: "type1_diabetes",
    label: "Type 1 Diabetes",
    shortLabel: "Type 1",
    tagline: "Insulin-dependent glucose control",
    description:
      "Track glucose, insulin doses, and carb intake. Built for the precision Type 1 requires.",
    icon: "water",
    primaryMetric: "glucose",
    accentColor: "#0EA5E9",
    gradientColors: ["#0EA5E9", "#6366F1"],
    features: {
      glucoseTracking: true,
      insulinTracking: true,
      bpTracking: false,
      carbCounting: true,
      weightTracking: true,
      symptomTracking: true,
      a1cTracking: true,
    },
    dashboardCards: [
      "glucose_hero",
      "risk_prediction",
      "insulin_reminder",
      "medication_adherence",
      "daily_stats",
      "recent_readings",
    ],
    alertThresholds: { glucoseLow: 70, glucoseHigh: 180 },
    quickActions: [
      { label: "Log Glucose", icon: "water", route: "/log-glucose", color: "#0EA5E9" },
      { label: "Log Insulin", icon: "medical", route: "/log-glucose", color: "#6366F1" },
      { label: "Log Meal", icon: "restaurant", route: "/(tabs)/history", color: "#14B8A6" },
    ],
    setupQuestions: [
      {
        id: "t1_years",
        question: "When were you diagnosed?",
        subtitle: "Helps us understand your experience level",
        type: "year_picker",
        key: "diagnosisYear",
        required: true,
      },
      {
        id: "t1_delivery",
        question: "How do you take insulin?",
        subtitle: "We'll customize reminders for your method",
        type: "single_choice",
        key: "insulinDelivery",
        options: [
          { value: "pump", label: "Insulin pump", subtitle: "Continuous delivery", icon: "radio" },
          { value: "mdi", label: "Multiple daily injections", subtitle: "4+ injections/day", icon: "medical" },
          { value: "basal_bolus", label: "Basal + bolus", subtitle: "2 types of insulin", icon: "time" },
          { value: "other", label: "Other method", icon: "ellipsis-horizontal" },
        ],
        required: true,
      },
      {
        id: "t1_a1c",
        question: "What's your target A1c?",
        subtitle: "Recommended: below 7% for most adults",
        type: "single_choice",
        key: "targetA1c",
        options: [
          { value: "below_65", label: "Below 6.5%", subtitle: "Very tight control" },
          { value: "below_7", label: "Below 7%", subtitle: "Standard target" },
          { value: "below_75", label: "Below 7.5%", subtitle: "Moderate control" },
          { value: "ask_doctor", label: "Ask my doctor", subtitle: "I'll check first" },
        ],
      },
      {
        id: "t1_hypo_aware",
        question: "Do you experience hypoglycemia unawareness?",
        subtitle: "Not feeling symptoms when your blood sugar drops low",
        type: "single_choice",
        key: "hypoglycemiaUnawareness",
        options: [
          { value: "yes", label: "Yes, I often don't notice", icon: "warning" },
          { value: "sometimes", label: "Sometimes", icon: "help-circle" },
          { value: "no", label: "No, I feel symptoms clearly", icon: "checkmark-circle" },
        ],
      },
      {
        id: "t1_caregiver",
        question: "Who should we alert in an emergency?",
        subtitle: "Critical glucose events will notify them by SMS",
        type: "text_input",
        key: "caregiverName",
        placeholder: "Caregiver's name (optional)",
      },
    ],
  },
  {
    id: "type2_diabetes",
    label: "Type 2 Diabetes",
    shortLabel: "Type 2",
    tagline: "Lifestyle & medication management",
    description:
      "Monitor glucose trends, track medications, and get lifestyle-based risk predictions.",
    icon: "pulse",
    primaryMetric: "glucose",
    accentColor: "#10B981",
    gradientColors: ["#10B981", "#0EA5E9"],
    features: {
      glucoseTracking: true,
      insulinTracking: false,
      bpTracking: true,
      carbCounting: false,
      weightTracking: true,
      symptomTracking: false,
      a1cTracking: true,
    },
    dashboardCards: [
      "glucose_hero",
      "risk_prediction",
      "medication_adherence",
      "daily_stats",
      "quick_actions",
      "recent_readings",
    ],
    alertThresholds: { glucoseLow: 70, glucoseHigh: 200 },
    quickActions: [
      { label: "Log Glucose", icon: "water", route: "/log-glucose", color: "#10B981" },
      { label: "Log Meal", icon: "restaurant", route: "/(tabs)/history", color: "#0EA5E9" },
      { label: "Medication", icon: "medkit", route: "/(tabs)/medication", color: "#14B8A6" },
    ],
    setupQuestions: [
      {
        id: "t2_treatment",
        question: "How do you currently manage Type 2?",
        subtitle: "Helps us prioritize the right reminders",
        type: "single_choice",
        key: "treatmentType",
        options: [
          { value: "diet_exercise", label: "Diet & exercise only", icon: "fitness" },
          { value: "oral_meds", label: "Oral medications", icon: "medical" },
          { value: "insulin", label: "Insulin injections", icon: "water" },
          { value: "combination", label: "Combination therapy", icon: "layers" },
        ],
        required: true,
      },
      {
        id: "t2_a1c",
        question: "What was your last A1c result?",
        subtitle: "If you don't know, that's okay — we'll help you track it",
        type: "single_choice",
        key: "lastA1c",
        options: [
          { value: "below_7", label: "Below 7%", subtitle: "Well controlled" },
          { value: "7_to_8", label: "7% – 8%", subtitle: "Slightly elevated" },
          { value: "8_to_9", label: "8% – 9%", subtitle: "Needs attention" },
          { value: "above_9", label: "Above 9%", subtitle: "Discuss with doctor" },
          { value: "unknown", label: "I don't know", subtitle: "That's fine" },
        ],
      },
      {
        id: "t2_exercise",
        question: "How often do you exercise?",
        subtitle: "Exercise significantly impacts glucose levels",
        type: "single_choice",
        key: "exerciseFrequency",
        options: [
          { value: "sedentary", label: "Rarely / never", icon: "bed" },
          { value: "light", label: "1–2 times/week", icon: "walk" },
          { value: "moderate", label: "3–4 times/week", icon: "bicycle" },
          { value: "active", label: "Daily", icon: "fitness" },
        ],
      },
      {
        id: "t2_complications",
        question: "Any known complications?",
        subtitle: "We'll tailor alerts accordingly. Select all that apply.",
        type: "multiple_choice",
        key: "complications",
        options: [
          { value: "none", label: "None currently", icon: "checkmark-circle" },
          { value: "neuropathy", label: "Neuropathy", icon: "body" },
          { value: "retinopathy", label: "Eye issues", icon: "eye" },
          { value: "kidney", label: "Kidney concerns", icon: "water" },
          { value: "cardiovascular", label: "Heart concerns", icon: "heart" },
        ],
      },
      {
        id: "t2_weight",
        question: "What's your current weight?",
        subtitle: "Used to calculate BMI and risk factors",
        type: "number_input",
        key: "weight",
        unit: "kg",
        min: 30,
        max: 300,
        placeholder: "75",
      },
    ],
  },
  {
    id: "hypertension",
    label: "Hypertension",
    shortLabel: "High BP",
    tagline: "Blood pressure monitoring & control",
    description:
      "Log BP readings, track trends, get early spike warnings, and manage your medications.",
    icon: "heart",
    primaryMetric: "blood_pressure",
    accentColor: "#EF4444",
    gradientColors: ["#EF4444", "#F59E0B"],
    features: {
      glucoseTracking: false,
      insulinTracking: false,
      bpTracking: true,
      carbCounting: false,
      weightTracking: true,
      symptomTracking: true,
      a1cTracking: false,
    },
    dashboardCards: [
      "bp_hero",
      "risk_prediction",
      "medication_adherence",
      "daily_stats",
      "symptom_log",
      "recent_readings",
    ],
    alertThresholds: {
      bpSystolicHigh: 140,
      bpDiastolicHigh: 90,
      bpSystolicLow: 90,
      bpDiastolicLow: 60,
    },
    quickActions: [
      { label: "Log BP", icon: "heart", route: "/log-glucose", color: "#EF4444" },
      { label: "Log Symptoms", icon: "body", route: "/(tabs)/history", color: "#F59E0B" },
      { label: "Medication", icon: "medkit", route: "/(tabs)/medication", color: "#10B981" },
    ],
    setupQuestions: [
      {
        id: "htn_target",
        question: "What's your BP target?",
        subtitle: "Most guidelines recommend below 130/80",
        type: "single_choice",
        key: "bpTarget",
        options: [
          { value: "130_80", label: "Below 130/80", subtitle: "Standard target" },
          { value: "140_90", label: "Below 140/90", subtitle: "Relaxed target" },
          { value: "doctor_set", label: "My doctor set it", subtitle: "Custom target" },
          { value: "unknown", label: "Not sure yet", subtitle: "We'll use 130/80" },
        ],
        required: true,
      },
      {
        id: "htn_meds",
        question: "Are you on blood pressure medication?",
        subtitle: "Helps us time your BP logging appropriately",
        type: "single_choice",
        key: "bpMedication",
        options: [
          { value: "yes_ace", label: "Yes — ACE inhibitor / ARB", icon: "medical" },
          { value: "yes_beta", label: "Yes — Beta blocker", icon: "medical" },
          { value: "yes_diuretic", label: "Yes — Diuretic", icon: "medical" },
          { value: "yes_other", label: "Yes — Other", icon: "medical" },
          { value: "no", label: "Not yet", icon: "close-circle" },
        ],
        required: true,
      },
      {
        id: "htn_family",
        question: "Family history of heart disease or stroke?",
        subtitle: "Genetic risk factors influence our predictions",
        type: "single_choice",
        key: "familyHistory",
        options: [
          { value: "yes", label: "Yes, close family", icon: "people" },
          { value: "possibly", label: "Possibly / unsure", icon: "help-circle" },
          { value: "no", label: "No", icon: "checkmark-circle" },
        ],
      },
      {
        id: "htn_symptoms",
        question: "Do you experience any of these?",
        subtitle: "Select all that apply",
        type: "multiple_choice",
        key: "symptoms",
        options: [
          { value: "headaches", label: "Frequent headaches" },
          { value: "dizziness", label: "Dizziness" },
          { value: "vision", label: "Vision changes" },
          { value: "chest", label: "Chest discomfort" },
          { value: "none", label: "None of these" },
        ],
      },
    ],
  },
  {
    id: "hypotension",
    label: "Hypotension",
    shortLabel: "Low BP",
    tagline: "Low blood pressure safety & monitoring",
    description:
      "Track BP dips, log symptoms like dizziness or fainting, and stay safely hydrated.",
    icon: "trending-down",
    primaryMetric: "blood_pressure",
    accentColor: "#8B5CF6",
    gradientColors: ["#8B5CF6", "#06B6D4"],
    features: {
      glucoseTracking: false,
      insulinTracking: false,
      bpTracking: true,
      carbCounting: false,
      weightTracking: false,
      symptomTracking: true,
      a1cTracking: false,
    },
    dashboardCards: [
      "bp_hero",
      "risk_prediction",
      "medication_adherence",
      "symptom_log",
      "hydration",
      "recent_readings",
    ],
    alertThresholds: {
      bpSystolicLow: 90,
      bpDiastolicLow: 60,
    },
    quickActions: [
      { label: "Log BP", icon: "heart", route: "/log-glucose", color: "#8B5CF6" },
      { label: "Log Symptom", icon: "body", route: "/(tabs)/history", color: "#06B6D4" },
      { label: "Hydration", icon: "water", route: "/(tabs)/history", color: "#10B981" },
    ],
    setupQuestions: [
      {
        id: "hypo_cause",
        question: "What's the known or suspected cause?",
        subtitle: "Helps us personalize your symptom tracking",
        type: "single_choice",
        key: "hypoCause",
        options: [
          { value: "dehydration", label: "Dehydration", icon: "water" },
          { value: "medication", label: "Medication side effect", icon: "medical" },
          { value: "postural", label: "Postural / standing up", icon: "person" },
          { value: "cardiac", label: "Heart-related", icon: "heart" },
          { value: "unknown", label: "Unknown / investigating", icon: "help-circle" },
        ],
        required: true,
      },
      {
        id: "hypo_fainting",
        question: "Have you experienced fainting or near-fainting?",
        subtitle: "We'll set more proactive alert thresholds",
        type: "single_choice",
        key: "faintingHistory",
        options: [
          { value: "frequent", label: "Yes, frequently", icon: "alert-circle" },
          { value: "occasional", label: "Yes, occasionally", icon: "warning" },
          { value: "once", label: "Once or twice", icon: "information-circle" },
          { value: "never", label: "Never", icon: "checkmark-circle" },
        ],
        required: true,
      },
      {
        id: "hypo_meds",
        question: "Are you on any medications?",
        subtitle: "Some medications can contribute to low BP",
        type: "single_choice",
        key: "onMedication",
        options: [
          { value: "yes_bp", label: "Yes — BP medication", icon: "medical" },
          { value: "yes_other", label: "Yes — other medication", icon: "medical" },
          { value: "no", label: "No medications", icon: "close-circle" },
        ],
      },
    ],
  },
  {
    id: "other",
    label: "General Wellness",
    shortLabel: "Wellness",
    tagline: "Custom health tracking",
    description:
      "Track the vitals that matter most to you with a flexible, personalized health dashboard.",
    icon: "leaf",
    primaryMetric: "custom",
    accentColor: "#14B8A6",
    gradientColors: ["#14B8A6", "#3B82F6"],
    features: {
      glucoseTracking: true,
      insulinTracking: false,
      bpTracking: true,
      carbCounting: false,
      weightTracking: true,
      symptomTracking: true,
      a1cTracking: false,
    },
    dashboardCards: [
      "glucose_hero",
      "medication_adherence",
      "daily_stats",
      "symptom_log",
      "quick_actions",
      "recent_readings",
    ],
    alertThresholds: { glucoseLow: 70, glucoseHigh: 200 },
    quickActions: [
      { label: "Log Reading", icon: "analytics", route: "/log-glucose", color: "#14B8A6" },
      { label: "Log Symptom", icon: "body", route: "/(tabs)/history", color: "#3B82F6" },
      { label: "Medication", icon: "medkit", route: "/(tabs)/medication", color: "#10B981" },
    ],
    setupQuestions: [
      {
        id: "gen_concern",
        question: "What's your primary health focus?",
        subtitle: "We'll lead with the most relevant tracking",
        type: "single_choice",
        key: "primaryConcern",
        options: [
          { value: "weight", label: "Weight management", icon: "body" },
          { value: "energy", label: "Energy & fatigue", icon: "flash" },
          { value: "sleep", label: "Sleep quality", icon: "moon" },
          { value: "stress", label: "Stress & mood", icon: "happy" },
          { value: "general", label: "General monitoring", icon: "analytics" },
        ],
        required: true,
      },
      {
        id: "gen_activity",
        question: "How active are you day-to-day?",
        type: "single_choice",
        key: "activityLevel",
        options: [
          { value: "sedentary", label: "Mostly sitting", icon: "desktop" },
          { value: "lightly_active", label: "Light activity", icon: "walk" },
          { value: "moderately_active", label: "Moderately active", icon: "bicycle" },
          { value: "very_active", label: "Very active", icon: "fitness" },
        ],
      },
    ],
  },
];

export function getConditionConfig(condition: ConditionType): ConditionConfig {
  return CONDITIONS.find((c) => c.id === condition) ?? CONDITIONS[1];
}
