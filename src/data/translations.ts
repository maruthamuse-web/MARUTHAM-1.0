import type { PreferredLanguage } from "../types/marutham";
import { normalizePreferredLanguage, translateKey } from "../i18n";

export interface UiTranslations {
  welcomeBack: string;
  platformTagline: string;
  heroTitle: string;
  heroSubtitle: string;
  myFarmSummary: string;
  recommendedCrops: string;
  relevantSchemes: string;
  localWeather: string;
  localMandiPrices: string;
  seasonalGuidance: string;
  cropHealthHelp: string;
  notificationsTitle: string;
  openMyFarm: string;
  openCropDoctor: string;
  askMaruthamAi: string;
  activeCropsCount: string;
  totalFarmArea: string;
  agroClimaticZone: string;
  allServicesHeading: string;
  smartCropCalendar: string;
  openCropCalendar: string;
  todaysTasks: string;
  upcomingActivities: string;
  overdueActivities: string;
  upcomingHarvests: string;
  cropGrowthProgress: string;
  smartReminders: string;
  monthlyView: string;
  weeklyView: string;
  seasonalView: string;
  cropWiseView: string;
  stateWiseView: string;
  districtWiseView: string;
  markCompleted: string;
  completedLabel: string;
  snoozeLabel: string;
}

export function getTranslations(
  language?: string,
  overrides?: Record<string, Record<string, string>>,
): UiTranslations {
  const lang: PreferredLanguage = normalizePreferredLanguage(language);
  const tr = (key: string) => translateKey(lang, key, overrides);
  return {
    welcomeBack: tr("home.welcomeBack"),
    platformTagline: tr("home.platformTagline"),
    heroTitle: tr("home.heroTitle"),
    heroSubtitle: tr("home.heroSubtitle"),
    myFarmSummary: tr("home.myFarmSummary"),
    recommendedCrops: tr("home.recommendedCrops"),
    relevantSchemes: tr("home.relevantSchemes"),
    localWeather: tr("home.localWeather"),
    localMandiPrices: tr("home.localMandiPrices"),
    seasonalGuidance: tr("home.seasonalGuidance"),
    cropHealthHelp: tr("home.cropHealthHelp"),
    notificationsTitle: tr("home.notificationsTitle"),
    openMyFarm: tr("home.openMyFarm"),
    openCropDoctor: tr("home.openCropDoctor"),
    askMaruthamAi: tr("home.askMaruthamAi"),
    activeCropsCount: tr("home.activeCropsCount"),
    totalFarmArea: tr("home.totalFarmArea"),
    agroClimaticZone: tr("home.agroClimaticZone"),
    allServicesHeading: tr("home.allServicesHeading"),
    smartCropCalendar: tr("home.smartCropCalendar"),
    openCropCalendar: tr("home.openCropCalendar"),
    todaysTasks: tr("home.todaysTasks"),
    upcomingActivities: tr("home.upcomingActivities"),
    overdueActivities: tr("home.overdueActivities"),
    upcomingHarvests: tr("home.upcomingHarvests"),
    cropGrowthProgress: tr("home.cropGrowthProgress"),
    smartReminders: tr("home.smartReminders"),
    monthlyView: tr("home.monthlyView"),
    weeklyView: tr("home.weeklyView"),
    seasonalView: tr("home.seasonalView"),
    cropWiseView: tr("home.cropWiseView"),
    stateWiseView: tr("home.stateWiseView"),
    districtWiseView: tr("home.districtWiseView"),
    markCompleted: tr("common.markCompleted"),
    completedLabel: tr("common.completed"),
    snoozeLabel: tr("common.snooze"),
  };
}

export interface SchemeUiLabels {
  pageTitle: string;
  pageSubtitle: string;
  discoverTab: string;
  savedTab: string;
  trackerTab: string;
  searchPlaceholder: string;
  officialPortalBtn: string;
  compareBtn: string;
  trackBtn: string;
  eligibilityHeading: string;
  verifiedCountLabel: string;
  needsVerificationLabel: string;
}

export function getSchemePageTranslations(
  language?: string,
  overrides?: Record<string, Record<string, string>>,
): SchemeUiLabels {
  const lang: PreferredLanguage = normalizePreferredLanguage(language);
  const tr = (key: string) => translateKey(lang, key, overrides);
  return {
    pageTitle: tr("schemes.title"),
    pageSubtitle: tr("schemes.subtitle"),
    discoverTab: tr("schemes.discoverTab"),
    savedTab: tr("schemes.savedTab"),
    trackerTab: tr("schemes.trackerTab"),
    searchPlaceholder: tr("schemes.searchPlaceholder"),
    officialPortalBtn: tr("schemes.officialPortalBtn"),
    compareBtn: tr("schemes.compareBtn"),
    trackBtn: tr("schemes.trackBtn"),
    eligibilityHeading: tr("schemes.eligibilityHeading"),
    verifiedCountLabel: tr("schemes.verifiedCount"),
    needsVerificationLabel: tr("schemes.needsVerification"),
  };
}
