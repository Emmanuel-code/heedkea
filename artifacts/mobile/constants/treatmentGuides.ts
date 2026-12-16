import { ConditionType } from "./conditions";

export interface MedicationInfo {
  name: string;
  class: string;
  purpose: string;
  commonSideEffects: string[];
  takenWith?: string;
}

export interface DietGuide {
  encourage: string[];
  limit: string[];
  avoid: string[];
  tip: string;
}

export interface ExerciseGuide {
  recommended: Array<{ name: string; durationMin: number; intensity: "low" | "moderate" | "vigorous"; icon: string }>;
  caution: string[];
  weeklyGoal: string;
}

export interface LifestyleTip {
  icon: string;
  title: string;
  body: string;
}

export interface TreatmentGuide {
  conditionId: ConditionType;
  overview: string;
  whenToCallEmergency: string[];
  medications: MedicationInfo[];
  diet: DietGuide;
  exercise: ExerciseGuide;
  lifestyle: LifestyleTip[];
  tutorials: Array<{ title: string; minutes: number; videoUrl?: string; description: string }>;
}

export const TREATMENT_GUIDES: Record<ConditionType, TreatmentGuide> = {
  type1_diabetes: {
    conditionId: "type1_diabetes",
    overview:
      "Type 1 diabetes requires lifelong insulin therapy. Tight glucose control reduces long-term complications. Pair every carbohydrate-containing meal with the appropriate bolus.",
    whenToCallEmergency: [
      "Glucose under 54 mg/dL with confusion or unconsciousness",
      "Vomiting with high glucose and ketones (possible DKA)",
      "Glucose stays above 300 mg/dL after a correction dose",
      "Rapid breathing, fruity breath, severe abdominal pain",
    ],
    medications: [
      { name: "Insulin Lispro (Humalog)", class: "Rapid-acting insulin", purpose: "Mealtime bolus to cover carbs", commonSideEffects: ["Hypoglycemia", "Injection-site reactions"], takenWith: "Within 15 min of meals" },
      { name: "Insulin Glargine (Lantus)", class: "Long-acting basal insulin", purpose: "24-hour background insulin", commonSideEffects: ["Hypoglycemia", "Weight gain"], takenWith: "Same time daily" },
      { name: "Glucagon emergency kit", class: "Rescue medication", purpose: "Reverse severe hypoglycemia", commonSideEffects: ["Nausea", "Vomiting"] },
    ],
    diet: {
      encourage: ["Non-starchy vegetables", "Lean protein", "Whole grains in measured portions", "Healthy fats (avocado, nuts, olive oil)"],
      limit: ["Sugary drinks", "White bread, white rice", "Fruit juice (whole fruit is fine)"],
      avoid: ["Skipping meals after a bolus", "Untreated low-carb workouts"],
      tip: "Carb-count every meal. 1 unit of bolus typically covers 10–15 g carbs — confirm your ratio with your endocrinologist.",
    },
    exercise: {
      recommended: [
        { name: "Brisk walking", durationMin: 30, intensity: "moderate", icon: "walk" },
        { name: "Light strength training", durationMin: 25, intensity: "moderate", icon: "barbell" },
        { name: "Swimming", durationMin: 30, intensity: "moderate", icon: "water" },
      ],
      caution: ["Always check glucose before exercising", "Carry fast-acting carbs (15g) at all times", "Reduce bolus by 25–50% before sustained activity"],
      weeklyGoal: "150 minutes of moderate aerobic + 2 strength sessions",
    },
    lifestyle: [
      { icon: "moon", title: "Consistent sleep", body: "Aim for 7–9 hours. Poor sleep raises insulin resistance." },
      { icon: "water", title: "Hydration", body: "Dehydration concentrates glucose in your blood. Sip water throughout the day." },
      { icon: "heart", title: "Stress management", body: "Cortisol spikes glucose. Try 5-minute breathing exercises twice daily." },
      { icon: "medical", title: "Rotate injection sites", body: "Avoids lipohypertrophy and keeps absorption predictable." },
    ],
    tutorials: [
      { title: "How to log your first reading", minutes: 2, description: "Walkthrough of the home dashboard and quick log button." },
      { title: "Setting up insulin reminders", minutes: 3, description: "Configure bolus + basal alerts that match your routine." },
      { title: "Understanding your AI insights", minutes: 4, description: "Make sense of trend cards and risk forecasts." },
    ],
  },

  type2_diabetes: {
    conditionId: "type2_diabetes",
    overview:
      "Type 2 diabetes is managed through diet, exercise, and often medication. Most people can significantly improve A1c with consistent lifestyle changes plus their prescribed therapy.",
    whenToCallEmergency: [
      "Glucose above 300 mg/dL with vomiting or extreme thirst",
      "Severe headache, blurred vision, or confusion",
      "Chest pain or shortness of breath",
      "Glucose under 60 mg/dL not responding to fast-acting carbs",
    ],
    medications: [
      { name: "Metformin", class: "Biguanide", purpose: "Reduces glucose production by the liver", commonSideEffects: ["GI upset", "Metallic taste"], takenWith: "Food, twice daily" },
      { name: "Semaglutide (Ozempic, Wegovy)", class: "GLP-1 agonist", purpose: "Improves glucose & supports weight loss", commonSideEffects: ["Nausea", "Constipation"], takenWith: "Weekly injection" },
      { name: "Empagliflozin (Jardiance)", class: "SGLT2 inhibitor", purpose: "Excretes excess glucose via urine", commonSideEffects: ["UTIs", "Dehydration"], takenWith: "Morning, with or without food" },
      { name: "Sitagliptin (Januvia)", class: "DPP-4 inhibitor", purpose: "Helps insulin release after meals", commonSideEffects: ["Joint pain", "Headache"] },
    ],
    diet: {
      encourage: ["Leafy greens & non-starchy vegetables", "Lean protein (fish, chicken, tofu)", "Beans and lentils", "Berries (lower glycemic index)"],
      limit: ["Refined carbs", "Tropical fruits in large amounts", "Processed snacks"],
      avoid: ["Sugar-sweetened beverages", "Fried foods", "Excessive alcohol"],
      tip: "Use the plate method: ½ vegetables, ¼ lean protein, ¼ whole grain or starchy vegetable.",
    },
    exercise: {
      recommended: [
        { name: "Walking after meals", durationMin: 15, intensity: "low", icon: "walk" },
        { name: "Cycling", durationMin: 30, intensity: "moderate", icon: "bicycle" },
        { name: "Resistance bands", durationMin: 20, intensity: "moderate", icon: "fitness" },
      ],
      caution: ["Check feet daily for cuts or blisters", "Stay hydrated", "Test glucose if you feel shaky"],
      weeklyGoal: "150 minutes moderate activity + 2–3 strength sessions",
    },
    lifestyle: [
      { icon: "restaurant", title: "Mindful eating", body: "Eat slowly. It takes 20 minutes for fullness signals to register." },
      { icon: "scale", title: "Weight goals", body: "Even 5–7% weight loss can significantly lower A1c." },
      { icon: "moon", title: "Sleep matters", body: "Less than 6 hours/night raises insulin resistance." },
      { icon: "happy", title: "Stress check", body: "Chronic stress elevates glucose. Try walks or guided breathing." },
    ],
    tutorials: [
      { title: "Logging glucose & meals", minutes: 2, description: "Quick capture from the home screen." },
      { title: "Reading your weekly trends", minutes: 3, description: "Use the History tab to spot patterns." },
      { title: "Setting up medication reminders", minutes: 2, description: "Never miss a dose with smart reminders." },
    ],
  },

  hypertension: {
    conditionId: "hypertension",
    overview:
      "Hypertension is the silent killer — most people feel nothing until damage occurs. Daily monitoring, medication adherence, and DASH-style nutrition reduce stroke and heart attack risk.",
    whenToCallEmergency: [
      "BP above 180/120 with chest pain, shortness of breath, or vision changes",
      "Sudden weakness, numbness, or trouble speaking (stroke signs)",
      "Severe headache that comes on suddenly",
      "Confusion or loss of consciousness",
    ],
    medications: [
      { name: "Lisinopril", class: "ACE inhibitor", purpose: "Relaxes blood vessels", commonSideEffects: ["Dry cough", "Dizziness"], takenWith: "Same time daily" },
      { name: "Losartan", class: "ARB", purpose: "Alternative when ACE causes cough", commonSideEffects: ["Dizziness", "High potassium"] },
      { name: "Amlodipine", class: "Calcium channel blocker", purpose: "Relaxes artery walls", commonSideEffects: ["Ankle swelling", "Flushing"] },
      { name: "Hydrochlorothiazide (HCTZ)", class: "Thiazide diuretic", purpose: "Reduces fluid volume", commonSideEffects: ["Increased urination", "Low potassium"], takenWith: "Morning" },
      { name: "Metoprolol", class: "Beta blocker", purpose: "Slows heart rate", commonSideEffects: ["Fatigue", "Cold extremities"] },
    ],
    diet: {
      encourage: ["DASH diet: fruits, vegetables, whole grains", "Low-fat dairy", "Potassium-rich foods (banana, sweet potato, spinach)", "Magnesium-rich foods (nuts, seeds)"],
      limit: ["Sodium under 1,500 mg/day", "Saturated fats", "Caffeine (some people are sensitive)"],
      avoid: ["Processed and canned foods (high sodium)", "Excess alcohol (>1–2 drinks)", "Smoking — quit completely"],
      tip: "Read every label for sodium. Restaurant meals often contain a full day's sodium in one dish.",
    },
    exercise: {
      recommended: [
        { name: "Walking", durationMin: 30, intensity: "moderate", icon: "walk" },
        { name: "Swimming or aqua aerobics", durationMin: 30, intensity: "moderate", icon: "water" },
        { name: "Yoga", durationMin: 25, intensity: "low", icon: "leaf" },
        { name: "Light cycling", durationMin: 30, intensity: "moderate", icon: "bicycle" },
      ],
      caution: ["Avoid heavy weightlifting if BP is uncontrolled", "Stop if dizzy or short of breath", "Warm up and cool down to avoid BP swings"],
      weeklyGoal: "150 minutes moderate cardio + flexibility sessions",
    },
    lifestyle: [
      { icon: "leaf", title: "Reduce sodium", body: "Cutting sodium (often under 1,500 mg/day) may help lower systolic BP for some people — ask your clinician what target fits you." },
      { icon: "heart", title: "Daily monitoring", body: "Measure morning + evening, same arm, same position." },
      { icon: "moon", title: "Sleep apnea check", body: "Snoring + fatigue? Untreated sleep apnea drives hypertension." },
      { icon: "happy", title: "Stress reduction", body: "Meditation 10 min/day may help some people lower systolic BP." },
    ],
    tutorials: [
      { title: "How to take an accurate BP reading", minutes: 3, description: "Cuff position, posture, and timing tips." },
      { title: "Understanding your BP categories", minutes: 2, description: "Normal, elevated, stage 1, stage 2, crisis." },
      { title: "Setting up emergency contacts", minutes: 2, description: "So your loved ones get notified during a crisis." },
    ],
  },

  hypotension: {
    conditionId: "hypotension",
    overview:
      "Hypotension can cause dizziness, fainting, and falls — especially when standing quickly. Hydration, salt intake (when approved), and slow position changes are key.",
    whenToCallEmergency: [
      "Loss of consciousness or seizure",
      "Confusion combined with cold, clammy skin",
      "Chest pain or rapid heart rate",
      "BP below 80/50 with dizziness that doesn't resolve",
    ],
    medications: [
      { name: "Fludrocortisone", class: "Mineralocorticoid", purpose: "Helps body retain salt and fluid", commonSideEffects: ["Swelling", "Headache"] },
      { name: "Midodrine", class: "Vasopressor", purpose: "Tightens blood vessels", commonSideEffects: ["Goosebumps", "Itchy scalp"], takenWith: "Avoid taking before lying down" },
      { name: "Pyridostigmine", class: "Cholinesterase inhibitor", purpose: "Used for orthostatic hypotension", commonSideEffects: ["GI upset", "Cramps"] },
    ],
    diet: {
      encourage: ["More water (8–10 cups/day)", "Salt (with doctor approval)", "Small frequent meals", "Compression socks during activity"],
      limit: ["Large carb-heavy meals (cause post-meal BP drops)", "Hot baths", "Standing still for long periods"],
      avoid: ["Alcohol (lowers BP further)", "Skipping meals", "Sudden standing"],
      tip: "Sip a glass of cold water 15 minutes before standing if you're prone to orthostatic dips.",
    },
    exercise: {
      recommended: [
        { name: "Recumbent cycling", durationMin: 25, intensity: "low", icon: "bicycle" },
        { name: "Swimming", durationMin: 30, intensity: "moderate", icon: "water" },
        { name: "Gentle yoga (avoid head-down poses)", durationMin: 20, intensity: "low", icon: "leaf" },
        { name: "Walking with rest breaks", durationMin: 20, intensity: "low", icon: "walk" },
      ],
      caution: ["Stand up slowly", "Avoid long hot showers", "Stay hydrated before and after"],
      weeklyGoal: "Build slowly: 90 minutes moderate activity to start",
    },
    lifestyle: [
      { icon: "water", title: "Stay hydrated", body: "Drink water consistently. Dehydration is the #1 trigger." },
      { icon: "bed", title: "Elevate head of bed", body: "Raise 4–6 inches to reduce morning dizziness." },
      { icon: "shirt", title: "Compression socks", body: "Knee-high 20–30 mmHg compression socks may help reduce blood pooling — check with your clinician first." },
      { icon: "warning", title: "Slow transitions", body: "Sit on the edge of the bed for 30 sec before standing." },
    ],
    tutorials: [
      { title: "Logging a low BP reading", minutes: 2, description: "What to do when readings are below target." },
      { title: "Symptom journaling", minutes: 3, description: "Track dizziness, fainting, and triggers." },
      { title: "Building a fall-prevention plan", minutes: 3, description: "Practical home safety tips." },
    ],
  },

  other: {
    conditionId: "other",
    overview:
      "General wellness tracking helps you understand baseline patterns. Whether monitoring weight, energy, or vitals, consistency is the key to spotting meaningful changes.",
    whenToCallEmergency: [
      "Chest pain, shortness of breath, or stroke symptoms",
      "Severe allergic reaction",
      "Sudden severe pain or injury",
      "Loss of consciousness",
    ],
    medications: [
      { name: "Multivitamin", class: "Supplement", purpose: "Fill nutritional gaps", commonSideEffects: ["Mild GI upset"] },
      { name: "Vitamin D3", class: "Supplement", purpose: "Bone & immune support", commonSideEffects: ["Rare at typical doses"] },
      { name: "Omega-3 (Fish oil)", class: "Supplement", purpose: "Heart & brain health", commonSideEffects: ["Fishy aftertaste"] },
    ],
    diet: {
      encourage: ["Whole foods", "Plenty of vegetables", "Adequate protein", "Healthy fats"],
      limit: ["Ultra-processed foods", "Added sugars"],
      avoid: ["Skipping meals chronically"],
      tip: "Aim for 30 different plant foods per week to build a diverse gut microbiome.",
    },
    exercise: {
      recommended: [
        { name: "Walking", durationMin: 30, intensity: "moderate", icon: "walk" },
        { name: "Strength training", durationMin: 30, intensity: "moderate", icon: "barbell" },
        { name: "Stretching / yoga", durationMin: 15, intensity: "low", icon: "leaf" },
      ],
      caution: ["Listen to your body", "Build up gradually", "Rest days matter"],
      weeklyGoal: "150 min moderate cardio + 2 strength sessions",
    },
    lifestyle: [
      { icon: "moon", title: "Sleep 7–9 hours", body: "The single most underrated health habit." },
      { icon: "happy", title: "Daily movement", body: "Even short walks reduce mortality risk." },
      { icon: "people", title: "Social connection", body: "Strong relationships rival exercise for longevity." },
      { icon: "leaf", title: "Time outside", body: "20 min in nature reduces cortisol measurably." },
    ],
    tutorials: [
      { title: "Customizing your dashboard", minutes: 2, description: "Show what matters most to you." },
      { title: "Setting personal goals", minutes: 3, description: "Make targets specific and measurable." },
      { title: "Using the AI companion", minutes: 3, description: "Ask questions about your trends." },
    ],
  },
};

export function getTreatmentGuide(condition: ConditionType): TreatmentGuide {
  return TREATMENT_GUIDES[condition] ?? TREATMENT_GUIDES.type2_diabetes;
}
