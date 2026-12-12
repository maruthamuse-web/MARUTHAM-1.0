import {
  Bell,
  CalendarDays,
  Compass,
  FileSpreadsheet,
  MapPin,
  Plus,
  ShieldCheck,
  Sprout,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  FARMER_CATEGORY_OPTIONS,
  getDistrictsForState,
  INDIAN_SOIL_TYPES,
  INDIAN_STATES,
  IRRIGATION_AVAILABILITY_OPTIONS,
} from "../../data/indiaLocations";
import {
  deleteCropCalendarTemplateInFirebase,
  saveCropCalendarTemplateInFirebase,
  saveDistrictCropMappingInFirebase,
  saveStateCropMappingInFirebase,
  subscribeCropCalendarTemplates,
  subscribeDistrictCropMappings,
  subscribeStateCropMappings,
  updateCropCatalogStatusInFirebase,
} from "../../services/cropCalendarService";
import { parseDatasetFileInBrowser } from "../../services/datasetClientParser";
import {
  bulkImportJsonRowsToCollection,
  createNotificationInFirebase,
  deleteCropCatalogItemInFirebase,
  deleteCropRecommendationRuleInFirebase,
  saveCropCatalogItemInFirebase,
  saveCropRecommendationRuleInFirebase,
  saveSchemeEligibilityRuleInFirebase,
  subscribeCropCatalog,
  subscribeCropRecommendations,
  subscribeSchemeEligibilityRules,
} from "../../services/personalizedFirestoreService";
import type {
  AuthUser,
  CalendarActivityTemplateItem,
  CropCalendarTemplate,
  CropCatalogItem,
  CropCatalogStatus,
  CropRecommendationRule,
  DistrictCropMapping,
  FarmerScheme,
  NotificationItem,
  SchemeEligibilityRule,
  StateCropMapping,
} from "../../types/marutham";

interface Props {
  user: AuthUser;
  schemes: FarmerScheme[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CatalogIntelligenceManager({ user, schemes, onNotice, onError }: Props) {
  const [catalog, setCatalog] = useState<CropCatalogItem[]>([]);
  const [cropRules, setCropRules] = useState<CropRecommendationRule[]>([]);
  const [eligRules, setEligRules] = useState<SchemeEligibilityRule[]>([]);
  const [stateMappings, setStateMappings] = useState<StateCropMapping[]>([]);
  const [districtMappings, setDistrictMappings] = useState<DistrictCropMapping[]>([]);
  const [calendarTemplates, setCalendarTemplates] = useState<CropCalendarTemplate[]>([]);

  // 1. Crop Catalog form
  const [cropForm, setCropForm] = useState({
    id: "",
    cropName: "",
    scientificName: "",
    category: "Millet / Cereal",
    imageUrl: "",
    seasons: "Kharif, Rabi",
    soilRequirements: "",
    waterRequirements: "",
    growingDurationDays: "115",
    rainfallRange: "",
    temperatureRange: "",
    sowingMonths: "",
    harvestMonths: "",
    cultivationGuidance: "",
    fertilizerGuidance: "",
    officialResourceName: "",
    officialResourceUrl: "",
    officialSource: "",
    climateNotes: "",
    status: "published" as CropCatalogStatus,
  });
  const [cropImgFile, setCropImgFile] = useState<File | null>(null);

  // 2. Recommendation Rule form
  const [recForm, setRecForm] = useState({
    cropId: "",
    state: "Karnataka",
    districtsText: "",
    seasonsText: "Kharif, Rabi",
    soilTypesText: INDIAN_SOIL_TYPES[1],
    waterText: IRRIGATION_AVAILABILITY_OPTIONS[5],
    minRainfallMm: "500",
    maxRainfallMm: "2200",
    priorityWeight: "88",
    suitabilitySummary: "",
    districtSpecificNote: "",
  });

  // 3. Scheme Eligibility Rule form
  const [eligForm, setEligForm] = useState({
    schemeId: "",
    applicableStatesText: "All India",
    applicableDistrictsText: "",
    minLandAcres: "0.25",
    maxLandAcres: "500",
    eligibleCropsText: "",
    farmerCategoriesText: "",
    maxAnnualIncomeInr: "0",
    requiresIrrigation: "any" as "any" | "yes" | "no",
    notes: "",
  });

  // 4. Bulk Importer
  const [importTarget, setImportTarget] = useState<
    | "crop_catalog"
    | "crop_recommendations"
    | "schemes"
    | "state_crop_mapping"
    | "district_crop_mapping"
    | "crop_calendar_templates"
  >("crop_catalog");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importJsonText, setImportJsonText] = useState("");
  const [importing, setImporting] = useState(false);

  // 5. Notifications Publisher
  const [notifForm, setNotifForm] = useState({
    targetState: "All",
    targetDistrict: "All",
    category: "new_farming_resources" as NotificationItem["category"],
    title: "",
    message: "",
    actionPath: "/crop-library",
  });

  // 6. State & District Calendar Mappings + Templates
  const [stateMapForm, setStateMapForm] = useState({
    state: "Karnataka",
    cropsText: "Ragi (Finger Millet), Paddy (Rice), Maize, Sugarcane, Groundnut, Cotton",
    seasonsSummary: "Kharif (Jun-Oct), Rabi (Nov-Feb), Zaid (Mar-May)",
    agroClimaticSummary: "",
    officialSource: "State Department of Agriculture / ICAR KVK",
  });

  const [distMapForm, setDistMapForm] = useState({
    state: "Karnataka",
    district: "Mandya",
    suitableCropsText: "Ragi (Finger Millet), Paddy (Rice), Sugarcane, Maize, Pulses",
    excludedText: "Coffee, Tea, Cardamom",
    sowingWindowNotes: "",
    soilAndIrrigationNotes: "",
    officialSource: "District KVK Package of Practices",
  });

  const [tplForm, setTplForm] = useState({
    id: "",
    cropName: "",
    applicableStatesText: "Karnataka, Tamil Nadu",
    applicableDistrictsText: "",
    season: "Kharif",
    durationDays: "120",
    officialSource: "ICAR / State Agricultural University Package of Practices",
    status: "published" as CropCatalogStatus,
    stepsJson: JSON.stringify(
      [
        {
          stepId: "s-1",
          activityName: "Land Preparation & Basal Compost",
          category: "land_preparation",
          dayOffsetStart: -10,
          dayOffsetEnd: -3,
          growthStage: "Land Preparation",
          explanation: "Prepares fine tilth and soil organic base.",
          instructions: "Plough and apply basal compost/FYM uniformly.",
          priority: "High",
          weatherSensitive: false,
          weatherRiskType: "none",
        },
        {
          stepId: "s-2",
          activityName: "Seed Treatment & Sowing",
          category: "sowing",
          dayOffsetStart: 0,
          dayOffsetEnd: 2,
          growthStage: "Sowing / Planting",
          explanation: "Optimal germination and early stand establishment.",
          instructions: "Sow certified treated seed at recommended row spacing.",
          priority: "Critical",
          weatherSensitive: true,
          weatherRiskType: "rain",
        },
      ],
      null,
      2
    ),
  });

  useEffect(() => {
    const unsubs = [
      subscribeCropCatalog((rows) => {
        setCatalog(rows);
        if (!recForm.cropId && rows[0]) {
          setRecForm((prev) => ({ ...prev, cropId: rows[0].id }));
        }
      }),
      subscribeCropRecommendations(setCropRules),
      subscribeSchemeEligibilityRules(setEligRules),
      subscribeStateCropMappings(setStateMappings),
      subscribeDistrictCropMappings(setDistrictMappings),
      subscribeCropCalendarTemplates(setCalendarTemplates),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => {
    if (!eligForm.schemeId && schemes[0]) {
      setEligForm((prev) => ({ ...prev, schemeId: schemes[0].id }));
    }
  }, [schemes, eligForm.schemeId]);

  const stateDistricts = useMemo(
    () => getDistrictsForState(recForm.state).map((d) => d.name),
    [recForm.state]
  );

  const notifDistricts = useMemo(
    () => (notifForm.targetState !== "All" ? getDistrictsForState(notifForm.targetState) : []),
    [notifForm.targetState]
  );

  const handleSaveCatalogCrop = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await saveCropCatalogItemInFirebase({
        item: {
          id: cropForm.id,
          cropName: cropForm.cropName,
          scientificName: cropForm.scientificName,
          category: cropForm.category,
          imageUrl:
            cropForm.imageUrl || "/src/assets/images/hero_marutham_field_1796187732251.jpg",
          suitableSeasons: cropForm.seasons
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          soilRequirements: cropForm.soilRequirements,
          waterRequirements: cropForm.waterRequirements,
          growingDurationDays: Number(cropForm.growingDurationDays) || 110,
          rainfallRange: cropForm.rainfallRange,
          temperatureRange: cropForm.temperatureRange,
          sowingMonths: cropForm.sowingMonths,
          harvestMonths: cropForm.harvestMonths,
          cultivationGuidance: cropForm.cultivationGuidance,
          fertilizerGuidance: cropForm.fertilizerGuidance,
          officialResourceName: cropForm.officialResourceName,
          officialResourceUrl: cropForm.officialResourceUrl,
          officialSource: cropForm.officialSource || cropForm.officialResourceName,
          lastVerifiedDate: new Date().toISOString().slice(0, 10),
          status: cropForm.status,
          climateNotes: cropForm.climateNotes,
        },
        imageFile: cropImgFile,
        actor: user,
      });
      onNotice(`Saved "${cropForm.cropName}" in Crop Catalog.`);
      setCropForm({
        id: "",
        cropName: "",
        scientificName: "",
        category: "Millet / Cereal",
        imageUrl: "",
        seasons: "Kharif, Rabi",
        soilRequirements: "",
        waterRequirements: "",
        growingDurationDays: "115",
        rainfallRange: "",
        temperatureRange: "",
        sowingMonths: "",
        harvestMonths: "",
        cultivationGuidance: "",
        fertilizerGuidance: "",
        officialResourceName: "",
        officialResourceUrl: "",
        officialSource: "",
        climateNotes: "",
        status: "published",
      });
      setCropImgFile(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save crop catalog entry.");
    }
  };

  const handleSaveRecommendationRule = async (e: FormEvent) => {
    e.preventDefault();
    const chosenCrop = catalog.find((c) => c.id === recForm.cropId) || catalog[0];
    if (!chosenCrop) return;
    try {
      const distList = recForm.districtsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const zones = getDistrictsForState(recForm.state)
        .filter((d) => distList.length === 0 || distList.includes(d.name))
        .map((d) => d.agroClimaticZone);

      await saveCropRecommendationRuleInFirebase(
        {
          id: "",
          cropId: chosenCrop.id,
          cropName: chosenCrop.cropName,
          state: recForm.state,
          districts: distList.length > 0 ? distList : stateDistricts,
          agroClimaticZones: Array.from(new Set(zones)),
          seasons: recForm.seasonsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          soilTypes: recForm.soilTypesText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          waterAvailability: recForm.waterText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          minRainfallMm: Number(recForm.minRainfallMm) || 400,
          maxRainfallMm: Number(recForm.maxRainfallMm) || 3000,
          priorityWeight: Number(recForm.priorityWeight) || 85,
          suitabilitySummary: recForm.suitabilitySummary,
          districtSpecificNote: recForm.districtSpecificNote,
        },
        user
      );
      onNotice(`Saved district recommendation rule for ${chosenCrop.cropName} in ${recForm.state}.`);
      setRecForm((prev) => ({
        ...prev,
        districtsText: "",
        suitabilitySummary: "",
        districtSpecificNote: "",
      }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save recommendation rule.");
    }
  };

  const handleSaveSchemeEligibility = async (e: FormEvent) => {
    e.preventDefault();
    const chosenScheme = schemes.find((s) => s.id === eligForm.schemeId) || schemes[0];
    if (!chosenScheme) return;
    try {
      await saveSchemeEligibilityRuleInFirebase(
        {
          id: `elig-${chosenScheme.id}`,
          schemeId: chosenScheme.id,
          schemeTitle: chosenScheme.title,
          applicableStates: eligForm.applicableStatesText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          applicableDistricts: eligForm.applicableDistrictsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          minLandAcres: Number(eligForm.minLandAcres) || 0,
          maxLandAcres: Number(eligForm.maxLandAcres) || 500,
          eligibleCrops: eligForm.eligibleCropsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          farmerCategories: eligForm.farmerCategoriesText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          maxAnnualIncomeInr: Number(eligForm.maxAnnualIncomeInr) || 0,
          requiresIrrigation: eligForm.requiresIrrigation,
          notes: eligForm.notes,
        },
        user
      );
      onNotice(`Saved eligibility criteria rule for "${chosenScheme.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save scheme eligibility rule.");
    }
  };

  const handleBulkImport = async (e: FormEvent) => {
    e.preventDefault();
    setImporting(true);
    try {
      let rows: Array<Record<string, unknown>> = [];
      if (importFile) {
        const parsed = await parseDatasetFileInBrowser(importFile);
        rows = parsed.previewRows;
      } else if (importJsonText.trim()) {
        const raw = JSON.parse(importJsonText);
        if (Array.isArray(raw)) rows = raw;
      }
      if (rows.length === 0) {
        onError("Provide a valid CSV/Excel/JSON file or paste a non-empty JSON array.");
        setImporting(false);
        return;
      }
      const count = await bulkImportJsonRowsToCollection({
        target: importTarget,
        rows,
        actor: user,
      });
      onNotice(`Imported ${count} rows into Firestore collection "${importTarget}".`);
      setImportFile(null);
      setImportJsonText("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handlePublishNotification = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createNotificationInFirebase(notifForm, user);
      onNotice(`Published advisory notification "${notifForm.title}" for ${notifForm.targetState}.`);
      setNotifForm((prev) => ({ ...prev, title: "", message: "" }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to publish notification.");
    }
  };

  const handleSaveStateMapping = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await saveStateCropMappingInFirebase(
        {
          id: `state-map-${stateMapForm.state.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
          state: stateMapForm.state,
          crops: stateMapForm.cropsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          seasonsSummary: stateMapForm.seasonsSummary,
          agroClimaticSummary: stateMapForm.agroClimaticSummary,
          officialSource: stateMapForm.officialSource,
          lastVerifiedDate: new Date().toISOString().slice(0, 10),
        },
        user
      );
      onNotice(`Saved crop calendar mapping for ${stateMapForm.state}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save state crop mapping.");
    }
  };

  const handleSaveDistrictMapping = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const distInfo = getDistrictsForState(distMapForm.state).find(
        (d) => d.name === distMapForm.district
      );
      await saveDistrictCropMappingInFirebase(
        {
          id: "",
          state: distMapForm.state,
          district: distMapForm.district,
          agroClimaticZone: distInfo?.agroClimaticZone || `${distMapForm.state} Agro Zone`,
          suitableCrops: distMapForm.suitableCropsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          excludedOrLimitedCrops: distMapForm.excludedText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          preferredSeasons: ["Kharif", "Rabi"],
          sowingWindowNotes: distMapForm.sowingWindowNotes,
          soilAndIrrigationNotes: distMapForm.soilAndIrrigationNotes,
          officialSource: distMapForm.officialSource,
          lastVerifiedDate: new Date().toISOString().slice(0, 10),
        },
        user
      );
      onNotice(`Saved district suitability mapping for ${distMapForm.district}, ${distMapForm.state}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save district crop mapping.");
    }
  };

  const handleSaveCalendarTemplate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const parsedSteps = JSON.parse(tplForm.stepsJson) as CalendarActivityTemplateItem[];
      if (!Array.isArray(parsedSteps) || parsedSteps.length === 0) {
        onError("Template steps must be a non-empty JSON array.");
        return;
      }
      await saveCropCalendarTemplateInFirebase(
        {
          id: tplForm.id || "",
          cropId: `cat-${tplForm.cropName.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
          cropName: tplForm.cropName,
          applicableStates: tplForm.applicableStatesText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          applicableDistricts: tplForm.applicableDistrictsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          season: tplForm.season,
          durationDays: Number(tplForm.durationDays) || 120,
          steps: parsedSteps,
          officialSource: tplForm.officialSource,
          lastVerifiedDate: new Date().toISOString().slice(0, 10),
          status: tplForm.status,
        },
        user
      );
      onNotice(`Saved Smart Crop Calendar template for "${tplForm.cropName}".`);
      setTplForm((prev) => ({ ...prev, id: "", cropName: "" }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save calendar template (check JSON steps).");
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Crop Catalog + State/District Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveCatalogCrop} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <Sprout className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">Manage Personalized Crop Catalog</h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Crop Name *"
              value={cropForm.cropName}
              onChange={(e) => setCropForm({ ...cropForm, cropName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Scientific Name"
              value={cropForm.scientificName}
              onChange={(e) => setCropForm({ ...cropForm, scientificName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Seasons (Kharif, Rabi)"
              value={cropForm.seasons}
              onChange={(e) => setCropForm({ ...cropForm, seasons: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="number"
              placeholder="Duration Days"
              value={cropForm.growingDurationDays}
              onChange={(e) => setCropForm({ ...cropForm, growingDurationDays: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <input
            type="text"
            required
            placeholder="Soil Requirements *"
            value={cropForm.soilRequirements}
            onChange={(e) => setCropForm({ ...cropForm, soilRequirements: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="text"
            required
            placeholder="Water Requirements *"
            value={cropForm.waterRequirements}
            onChange={(e) => setCropForm({ ...cropForm, waterRequirements: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <textarea
            rows={2}
            required
            placeholder="Cultivation Guidance *"
            value={cropForm.cultivationGuidance}
            onChange={(e) => setCropForm({ ...cropForm, cultivationGuidance: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Rainfall Range (e.g., 500–900 mm)"
              value={cropForm.rainfallRange}
              onChange={(e) => setCropForm({ ...cropForm, rainfallRange: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Temp Range (e.g., 22–34°C)"
              value={cropForm.temperatureRange}
              onChange={(e) => setCropForm({ ...cropForm, temperatureRange: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Sowing Months (e.g., Jun – Aug)"
              value={cropForm.sowingMonths}
              onChange={(e) => setCropForm({ ...cropForm, sowingMonths: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Harvest Months (e.g., Oct – Nov)"
              value={cropForm.harvestMonths}
              onChange={(e) => setCropForm({ ...cropForm, harvestMonths: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Official Resource Name (e.g., ICAR)"
              value={cropForm.officialResourceName}
              onChange={(e) => setCropForm({ ...cropForm, officialResourceName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="url"
              placeholder="Official URL (https://...)"
              value={cropForm.officialResourceUrl}
              onChange={(e) => setCropForm({ ...cropForm, officialResourceUrl: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold mb-1">Upload Crop Photo (Storage)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setCropImgFile(e.target.files?.[0] || null)}
                className="block text-xs text-[#334438]"
              />
            </div>
            <select
              value={cropForm.status}
              onChange={(e) => setCropForm({ ...cropForm, status: e.target.value as CropCatalogStatus })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              <option value="published">Workflow: Published</option>
              <option value="approved">Workflow: Approved</option>
              <option value="draft">Workflow: Draft</option>
              <option value="archived">Workflow: Archived</option>
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Crop Catalog Item</span>
          </button>

          <div className="pt-3 border-t border-[#EEF4EE] max-h-60 overflow-y-auto divide-y divide-[#EEF4EE]">
            {catalog.map((c) => (
              <div key={c.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F1F14]">
                  {c.cropName} · {c.growingDurationDays}d{" "}
                  <span className="text-[11px] font-normal text-[#5E7263]">
                    ({c.status || "published"})
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Workflow status for ${c.cropName}`}
                    value={c.status || "published"}
                    onChange={(e) =>
                      void updateCropCatalogStatusInFirebase(
                        c.id,
                        e.target.value as CropCatalogStatus,
                        user
                      ).then(() => onNotice(`Set ${c.cropName} workflow to ${e.target.value}.`))
                    }
                    className="px-2 py-1 rounded-lg border border-[#CBD8CB] bg-white text-[11px]"
                  >
                    <option value="draft">Draft</option>
                    <option value="approved">Approved</option>
                    <option value="published">Published</option>
                    <option value="archived">Archived</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void deleteCropCatalogItemInFirebase(c.id, user)}
                    className="text-[#991B1B] hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </form>

        {/* 2. State & District Crop Mapping */}
        <form onSubmit={handleSaveRecommendationRule} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <Compass className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">State & District Crop Mapping</h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={recForm.cropId}
              onChange={(e) => setRecForm({ ...recForm, cropId: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {catalog.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cropName}
                </option>
              ))}
            </select>
            <select
              value={recForm.state}
              onChange={(e) => setRecForm({ ...recForm, state: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold">Districts (comma-separated)</label>
              <button
                type="button"
                onClick={() =>
                  setRecForm({ ...recForm, districtsText: stateDistricts.join(", ") })
                }
                className="text-[11px] font-semibold text-[#166534] underline"
              >
                Fill {recForm.state} Districts
              </button>
            </div>
            <input
              type="text"
              placeholder="e.g., Mandya, Mysuru, Hassan"
              value={recForm.districtsText}
              onChange={(e) => setRecForm({ ...recForm, districtsText: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Seasons (Kharif, Rabi)"
              value={recForm.seasonsText}
              onChange={(e) => setRecForm({ ...recForm, seasonsText: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="number"
              min="1"
              max="100"
              placeholder="Priority Weight (1-100)"
              value={recForm.priorityWeight}
              onChange={(e) => setRecForm({ ...recForm, priorityWeight: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <textarea
            rows={2}
            required
            placeholder="Why suitable in this State/District? *"
            value={recForm.suitabilitySummary}
            onChange={(e) => setRecForm({ ...recForm, suitabilitySummary: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
          />
          <input
            type="text"
            placeholder="District-specific advisory note"
            value={recForm.districtSpecificNote}
            onChange={(e) => setRecForm({ ...recForm, districtSpecificNote: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Mapping Rule</span>
          </button>

          <div className="pt-3 border-t border-[#EEF4EE] max-h-52 overflow-y-auto divide-y divide-[#EEF4EE]">
            {cropRules.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <span>
                  <strong className="text-[#0F1F14]">{r.cropName}</strong> · {r.state} (
                  {r.districts.slice(0, 3).join(", ")})
                </span>
                <button
                  type="button"
                  onClick={() => void deleteCropRecommendationRuleInFirebase(r.id, user)}
                  className="text-[#991B1B] hover:underline"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </form>
      </div>

      {/* 3. Scheme Eligibility Rules + Bulk JSON/CSV Import */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveSchemeEligibility} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <ShieldCheck className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">Configure Scheme Eligibility Rules</h2>
          </div>
          <select
            value={eligForm.schemeId}
            onChange={(e) => setEligForm({ ...eligForm, schemeId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            {schemes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Applicable States (All India or Karnataka)"
              value={eligForm.applicableStatesText}
              onChange={(e) =>
                setEligForm({ ...eligForm, applicableStatesText: e.target.value })
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Districts (blank for whole state)"
              value={eligForm.applicableDistrictsText}
              onChange={(e) =>
                setEligForm({ ...eligForm, applicableDistrictsText: e.target.value })
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="number"
              step="0.1"
              placeholder="Min Land Acres"
              value={eligForm.minLandAcres}
              onChange={(e) => setEligForm({ ...eligForm, minLandAcres: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="number"
              step="0.5"
              placeholder="Max Land Acres"
              value={eligForm.maxLandAcres}
              onChange={(e) => setEligForm({ ...eligForm, maxLandAcres: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Required Crops (blank = any)"
              value={eligForm.eligibleCropsText}
              onChange={(e) => setEligForm({ ...eligForm, eligibleCropsText: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <select
              value={eligForm.requiresIrrigation}
              onChange={(e) =>
                setEligForm({
                  ...eligForm,
                  requiresIrrigation: e.target.value as "any" | "yes" | "no",
                })
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              <option value="any">Any Water Source</option>
              <option value="yes">Requires Active Irrigation Source</option>
              <option value="no">Rainfed Focus</option>
            </select>
          </div>
          <input
            type="text"
            placeholder={`Farmer Categories (e.g., ${FARMER_CATEGORY_OPTIONS[0]}, ${FARMER_CATEGORY_OPTIONS[1]})`}
            value={eligForm.farmerCategoriesText}
            onChange={(e) =>
              setEligForm({ ...eligForm, farmerCategoriesText: e.target.value })
            }
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            Save Scheme Eligibility Rule ({eligRules.length} active)
          </button>
        </form>

        {/* 4. Bulk JSON / CSV Import */}
        <form onSubmit={handleBulkImport} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <FileSpreadsheet className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">Bulk JSON / CSV / Excel Import</h2>
          </div>
          <p className="text-xs text-[#4B5E50]">
            Import structured agricultural records directly into live Firestore collections for immediate farmer availability.
          </p>
          <select
            value={importTarget}
            onChange={(e) =>
              setImportTarget(
                e.target.value as
                  | "crop_catalog"
                  | "crop_recommendations"
                  | "schemes"
                  | "state_crop_mapping"
                  | "district_crop_mapping"
                  | "crop_calendar_templates"
              )
            }
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            <option value="crop_catalog">Target: crop_catalog</option>
            <option value="crop_recommendations">Target: crop_recommendations</option>
            <option value="schemes">Target: schemes</option>
            <option value="state_crop_mapping">Target: state_crop_mapping</option>
            <option value="district_crop_mapping">Target: district_crop_mapping</option>
            <option value="crop_calendar_templates">Target: crop_calendar_templates</option>
          </select>
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.json"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="block text-xs text-[#334438]"
          />
          <textarea
            rows={3}
            placeholder='Or paste JSON array: [{"cropName":"Areca","state":"Karnataka","districts":["Shivamogga"]}]'
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
          />
          <button
            type="submit"
            disabled={importing}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{importing ? "Importing..." : "Run Bulk Import"}</span>
          </button>
        </form>
      </div>

      {/* 5. Regional Farmer Notifications & Advisories */}
      <form onSubmit={handlePublishNotification} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#14532D]">
          <Bell className="w-5 h-5 text-[#16A34A]" />
          <h2 className="font-display text-lg font-bold">Publish Farmer Advisory / Notification</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={notifForm.targetState}
            onChange={(e) =>
              setNotifForm({ ...notifForm, targetState: e.target.value, targetDistrict: "All" })
            }
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            <option value="All">All States</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={notifForm.targetDistrict}
            onChange={(e) => setNotifForm({ ...notifForm, targetDistrict: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            <option value="All">All Districts</option>
            {notifDistricts.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={notifForm.category}
            onChange={(e) =>
              setNotifForm({
                ...notifForm,
                category: e.target.value as NotificationItem["category"],
              })
            }
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            <option value="general_announcement">General Announcement</option>
            <option value="government_schemes">Government Schemes</option>
            <option value="weather_alerts">Weather Alerts</option>
            <option value="crop_disease_alerts">Crop Disease Alerts</option>
            <option value="pest_weed_alerts">Pest and Weed Alerts</option>
            <option value="marketplace_updates">Marketplace Updates</option>
            <option value="new_farming_resources">New Farming Resources</option>
            <option value="crop_calendar_updates">Crop Calendar Updates</option>
            <option value="irrigation_alerts">Irrigation Alerts</option>
            <option value="important_admin_messages">Important Admin Messages</option>
          </select>

          <input
            type="text"
            placeholder="Action Route (/schemes)"
            value={notifForm.actionPath}
            onChange={(e) => setNotifForm({ ...notifForm, actionPath: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
        </div>
        <input
          type="text"
          required
          placeholder="Advisory Headline *"
          value={notifForm.title}
          onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
        />
        <textarea
          rows={2}
          required
          placeholder="Advisory Message for Farmers *"
          value={notifForm.message}
          onChange={(e) => setNotifForm({ ...notifForm, message: e.target.value })}
          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
        >
          Broadcast Advisory to Farmer Homepages
        </button>
      </form>

      {/* 6. Smart Crop Calendar: All-India State & District Mappings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveStateMapping} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <MapPin className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">
              State / UT Crop Calendar Mapping ({stateMappings.length})
            </h2>
          </div>
          <select
            value={stateMapForm.state}
            onChange={(e) => {
              const st = e.target.value;
              const existing = stateMappings.find((m) => m.state === st);
              setStateMapForm({
                state: st,
                cropsText: existing ? existing.crops.join(", ") : stateMapForm.cropsText,
                seasonsSummary: existing ? existing.seasonsSummary : stateMapForm.seasonsSummary,
                agroClimaticSummary: existing ? existing.agroClimaticSummary : "",
                officialSource: existing?.officialSource || "State Department of Agriculture",
              });
            }}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Primary State Crops (comma-separated)"
            value={stateMapForm.cropsText}
            onChange={(e) => setStateMapForm({ ...stateMapForm, cropsText: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="text"
            placeholder="Seasons Summary"
            value={stateMapForm.seasonsSummary}
            onChange={(e) => setStateMapForm({ ...stateMapForm, seasonsSummary: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <textarea
            rows={2}
            placeholder="Agro-Climatic Summary"
            value={stateMapForm.agroClimaticSummary}
            onChange={(e) =>
              setStateMapForm({ ...stateMapForm, agroClimaticSummary: e.target.value })
            }
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            Save State / UT Mapping
          </button>
        </form>

        <form onSubmit={handleSaveDistrictMapping} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#14532D]">
            <Compass className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold">
              District Crop Suitability &amp; Exclusions ({districtMappings.length})
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={distMapForm.state}
              onChange={(e) => {
                const st = e.target.value;
                const firstDist = getDistrictsForState(st)[0]?.name || "";
                setDistMapForm({ ...distMapForm, state: st, district: firstDist });
              }}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={distMapForm.district}
              onChange={(e) => setDistMapForm({ ...distMapForm, district: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {getDistrictsForState(distMapForm.state).map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            placeholder="Suitable Crops (comma-separated)"
            value={distMapForm.suitableCropsText}
            onChange={(e) =>
              setDistMapForm({ ...distMapForm, suitableCropsText: e.target.value })
            }
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="text"
            placeholder="Excluded / Non-Suitable Crops (e.g., Coffee, Tea)"
            value={distMapForm.excludedText}
            onChange={(e) => setDistMapForm({ ...distMapForm, excludedText: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="text"
            placeholder="District Sowing Window Notes"
            value={distMapForm.sowingWindowNotes}
            onChange={(e) =>
              setDistMapForm({ ...distMapForm, sowingWindowNotes: e.target.value })
            }
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
          >
            Save District Mapping
          </button>
        </form>
      </div>

      {/* 7. Crop Calendar Activity Templates Manager */}
      <form onSubmit={handleSaveCalendarTemplate} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#14532D]">
          <CalendarDays className="w-5 h-5 text-[#16A34A]" />
          <h2 className="font-display text-lg font-bold">
            Smart Crop Calendar Templates ({calendarTemplates.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder="Crop Name (e.g., Ragi (Finger Millet))"
            value={tplForm.cropName}
            onChange={(e) => setTplForm({ ...tplForm, cropName: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="text"
            placeholder="Applicable States (comma separated)"
            value={tplForm.applicableStatesText}
            onChange={(e) => setTplForm({ ...tplForm, applicableStatesText: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <input
            type="number"
            min="20"
            max="600"
            placeholder="Duration Days"
            value={tplForm.durationDays}
            onChange={(e) => setTplForm({ ...tplForm, durationDays: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
          />
          <select
            value={tplForm.status}
            onChange={(e) => setTplForm({ ...tplForm, status: e.target.value as CropCatalogStatus })}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            <option value="published">Status: Published</option>
            <option value="approved">Status: Approved</option>
            <option value="draft">Status: Draft</option>
            <option value="archived">Status: Archived</option>
          </select>
        </div>
        <textarea
          rows={5}
          value={tplForm.stepsJson}
          onChange={(e) => setTplForm({ ...tplForm, stepsJson: e.target.value })}
          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
        >
          Save Calendar Template
        </button>

        <div className="pt-3 border-t border-[#EEF4EE] max-h-56 overflow-y-auto divide-y divide-[#EEF4EE]">
          {calendarTemplates.map((tpl) => (
            <div key={tpl.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                <strong className="text-[#0F1F14]">{tpl.cropName}</strong> · {tpl.durationDays}d ·{" "}
                {tpl.steps.length} activities · {tpl.applicableStates.slice(0, 3).join(", ")} (
                {tpl.status})
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setTplForm({
                      id: tpl.id,
                      cropName: tpl.cropName,
                      applicableStatesText: tpl.applicableStates.join(", "),
                      applicableDistrictsText: tpl.applicableDistricts.join(", "),
                      season: tpl.season,
                      durationDays: String(tpl.durationDays),
                      officialSource: tpl.officialSource,
                      status: tpl.status,
                      stepsJson: JSON.stringify(tpl.steps, null, 2),
                    })
                  }
                  className="text-[#14532D] font-semibold hover:underline"
                >
                  Load to Edit
                </button>
                <button
                  type="button"
                  onClick={() => void deleteCropCalendarTemplateInFirebase(tpl.id, user)}
                  className="text-[#991B1B] hover:underline"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}
