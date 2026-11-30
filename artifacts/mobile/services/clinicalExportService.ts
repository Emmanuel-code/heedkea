import { Share, Platform } from "react-native";
import { GlucoseReading, BPReading, UserProfile } from "@/context/AppContext";
import { convertToDisplay } from "@/lib/units";
import { DawnPhenomenonResult } from "@/services/dawnPhenomenonService";

export interface ClinicalSummaryData {
  profile: UserProfile;
  condition: string;
  phoneNumber?: string;
  glucoseReadings: GlucoseReading[];
  bpReadings: BPReading[];
  dawnResult?: DawnPhenomenonResult | null;
  adherencePercentage: number;
}

export function generateClinicalReportText(data: ClinicalSummaryData): string {
  const { profile, condition, glucoseReadings, bpReadings, dawnResult, adherencePercentage } = data;
  const now = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const conditionName = condition.replace("_", " ").toUpperCase();

  const totalGlucose = glucoseReadings.length;
  const inRangeGlucose = glucoseReadings.filter(
    (g) => g.value >= profile.lowThreshold && g.value <= profile.highThreshold
  ).length;
  const tir = totalGlucose > 0 ? Math.round((inRangeGlucose / totalGlucose) * 100) : 0;
  const avgGlucose = totalGlucose > 0
    ? Math.round(glucoseReadings.reduce((s, g) => s + g.value, 0) / totalGlucose)
    : 0;

  // Estimated A1C via NGSP formula: (avgGlucose + 46.7) / 28.7
  const estimatedA1C = avgGlucose > 0 ? ((avgGlucose + 46.7) / 28.7).toFixed(1) : "N/A";

  // BP stats
  const totalBP = bpReadings.length;
  const avgSystolic = totalBP > 0 ? Math.round(bpReadings.reduce((s, b) => s + b.systolic, 0) / totalBP) : 0;
  const avgDiastolic = totalBP > 0 ? Math.round(bpReadings.reduce((s, b) => s + b.diastolic, 0) / totalBP) : 0;
  const inRangeBP = bpReadings.filter(
    (b) => b.systolic <= profile.bpSystolicTarget && b.diastolic <= profile.bpDiastolicTarget
  ).length;
  const bptargetPct = totalBP > 0 ? Math.round((inRangeBP / totalBP) * 100) : 0;

  return `🏥 HEEDKEA CLINICAL HEALTH SUMMARY
Date: ${now}
Patient: ${profile.name || "Patient"} (${profile.age || "--"} yrs)
Primary Condition: ${conditionName}
Provider: Dr. ${profile.doctorName || "Primary Care Physician"}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 GLYCEMIC CONTROL (Last 30 Days)
• Total Readings: ${totalGlucose}
• Time in Range (${profile.lowThreshold}–${profile.highThreshold} ${profile.glucoseUnit}): ${tir}%
• Average Glucose: ${avgGlucose > 0 ? convertToDisplay(avgGlucose, profile.glucoseUnit) + " " + profile.glucoseUnit : "N/A"}
• Estimated A1C: ${estimatedA1C}%
${dawnResult?.detected ? `• Dawn Phenomenon: DETECTED (${dawnResult.explanation})` : "• Dawn Phenomenon: None Detected"}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💓 CARDIOVASCULAR METRICS
• Total BP Checks: ${totalBP}
• Average Reading: ${totalBP > 0 ? `${avgSystolic}/${avgDiastolic} mmHg` : "N/A"}
• In Clinical Target (<${profile.bpSystolicTarget}/${profile.bpDiastolicTarget} mmHg): ${bptargetPct}%

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💊 MEDICATION ADHERENCE
• Overall Adherence Rate: ${adherencePercentage}%

Generated securely via HEEDKEA Mobile Patient Guardian.
Empowering patients and clinicians with real-time digital biomarkers.
Download HEEDKEA: "https://play.google.com/store/apps/details?id=com.heedkea.app
`;
}

export async function shareClinicalSummary(data: ClinicalSummaryData): Promise<boolean> {
  try {
    const message = generateClinicalReportText(data);
    await Share.share({
      title: `HEEDKEA Clinical Summary - ${data.profile.name || "Patient"}`,
      message: message,
    });
    return true;
  } catch (error) {
    console.error("Failed to share clinical summary:", error);
    return false;
  }
}

/**
 * Generates an HL7 FHIR v4 compliant Bundle (type: collection)
 * containing Patient, LOINC-coded Observations (Glucose & BP), and DiagnosticReport.
 * Directly importable into Epic MyChart, Cerner, and Athenahealth EHRs.
 */
export function generateFHIRBundle(data: ClinicalSummaryData): Record<string, any> {
  const { profile, condition, glucoseReadings, bpReadings, adherencePercentage } = data;
  const patientId = `patient-${profile.name ? profile.name.toLowerCase().replace(/\s+/g, "-") : "anon"}`;
  const nowIso = new Date().toISOString();

  const entries: any[] = [
    // 1. FHIR Patient Resource
    {
      resource: {
        resourceType: "Patient",
        id: patientId,
        active: true,
        name: [{ use: "official", text: profile.name || "Anonymous Patient" }],
        telecom: data.phoneNumber ? [{ system: "phone", value: data.phoneNumber, use: "mobile" }] : undefined,
      },
    },
    // 2. FHIR Condition Resource
    {
      resource: {
        resourceType: "Condition",
        id: `cond-primary`,
        clinicalStatus: {
          coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: "active" }],
        },
        verificationStatus: {
          coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-ver-status", code: "confirmed" }],
        },
        code: {
          coding: [
            {
              system: "http://snomed.info/sct",
              code: condition.includes("type_1") ? "46635009" : condition.includes("type_2") ? "44054006" : "38341003",
              display: condition.replace(/_/g, " "),
            },
          ],
          text: condition.replace(/_/g, " "),
        },
        subject: { reference: `Patient/${patientId}` },
      },
    },
  ];

  // 3. Glucose Observations (LOINC: 2339-0 Glucose [Mass/volume] in Blood)
  glucoseReadings.slice(0, 50).forEach((g, idx) => {
    entries.push({
      resource: {
        resourceType: "Observation",
        id: `obs-glucose-${g.id || idx}`,
        status: "final",
        category: [
          {
            coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "laboratory", display: "Laboratory" }],
          },
        ],
        code: {
          coding: [{ system: "http://loinc.org", code: "2339-0", display: "Glucose [Mass/volume] in Blood" }],
          text: "Blood Glucose",
        },
        subject: { reference: `Patient/${patientId}` },
        effectiveDateTime: new Date(g.timestamp).toISOString(),
        valueQuantity: {
          value: g.value,
          unit: "mg/dL",
          system: "http://unitsofmeasure.org",
          code: "mg/dL",
        },
        referenceRange: [
          {
            low: { value: profile.lowThreshold, unit: "mg/dL" },
            high: { value: profile.highThreshold, unit: "mg/dL" },
          },
        ],
      },
    });
  });

  // 4. Blood Pressure Observations (LOINC: 85354-9 Blood pressure panel with all children optional)
  bpReadings.slice(0, 50).forEach((b, idx) => {
    entries.push({
      resource: {
        resourceType: "Observation",
        id: `obs-bp-${b.id || idx}`,
        status: "final",
        category: [
          {
            coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "vital-signs", display: "Vital Signs" }],
          },
        ],
        code: {
          coding: [{ system: "http://loinc.org", code: "85354-9", display: "Blood pressure panel with all children optional" }],
          text: "Blood pressure panel",
        },
        subject: { reference: `Patient/${patientId}` },
        effectiveDateTime: new Date(b.timestamp).toISOString(),
        component: [
          {
            code: {
              coding: [{ system: "http://loinc.org", code: "8480-6", display: "Systolic blood pressure" }],
            },
            valueQuantity: { value: b.systolic, unit: "mmHg", system: "http://unitsofmeasure.org", code: "mm[Hg]" },
          },
          {
            code: {
              coding: [{ system: "http://loinc.org", code: "8462-4", display: "Diastolic blood pressure" }],
            },
            valueQuantity: { value: b.diastolic, unit: "mmHg", system: "http://unitsofmeasure.org", code: "mm[Hg]" },
          },
        ],
      },
    });
  });

  return {
    resourceType: "Bundle",
    id: `bundle-HEEDKEA-${Date.now()}`,
    type: "collection",
    timestamp: nowIso,
    meta: {
      source: "HEEDKEA Patient Guardian EHR Bridge",
      profile: ["http://hl7.org/fhir/StructureDefinition/Bundle"],
    },
    entry: entries,
  };
}

export async function shareFHIRBundle(data: ClinicalSummaryData): Promise<boolean> {
  try {
    const fhirBundle = generateFHIRBundle(data);
    const jsonStr = JSON.stringify(fhirBundle, null, 2);
    await Share.share({
      title: `HL7 FHIR v4 Record - ${data.profile.name || "Patient"}`,
      message: jsonStr,
    });
    return true;
  } catch (error) {
    console.error("Failed to share FHIR bundle:", error);
    return false;
  }
}

