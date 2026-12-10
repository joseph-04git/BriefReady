import { ProjectType } from "./schemas";

const AI_ML_PROJECT_PATTERN =
  /\b(?:machine learning|machine-learning|deep learning|artificial intelligence|ai\/ml|ml\b|ml-based|ml model|neural network|computer vision|natural language processing|nlp|ai[- ](?:powered|based|driven)|ai (?:model|system|project|classifier|detector))\b/i;
const IOT_PROJECT_PATTERN =
  /\b(?:iot|internet of things|smart home|home automation|microcontroller|embedded system)\b/i;
const AGRICULTURE_HARDWARE_CONTEXT =
  /\b(?:agricultur\w*|farm|field|crop|wildlife|animal|livestock|ranch|poach\w*|conservation|protection)\b/i;
const AGRICULTURE_CHECKLIST_CONTEXT =
  /\b(?:agricultur\w*|farm|crop|wildlife|animal|livestock|ranch|poach\w*|conservation)\b/i;
const HARDWARE_SIGNAL =
  /\b(?:sensor|sensors|camera|cameras|drone|embedded|device|devices|hardware)\b/i;
const MONITORING_SIGNAL =
  /\b(?:monitor\w*|detect\w*|track\w*|protect\w*|alert\w*|mobile)\b/i;
const CONNECTED_HARDWARE_PATTERN =
  /\b(?:sensor|sensors|microcontroller|arduino|esp32|raspberry pi)\b/i;
const CONNECTIVITY_PATTERN =
  /\b(?:wi[- ]?fi|bluetooth|zigbee|cellular|connectivity|firmware|power source)\b/i;
const MOBILE_APPLICATION_PATTERN =
  /\b(?:mobile|android|ios|native)\s+(?:attendance\s+)?(?:application|app)\b|\b(?:application|app)\b.{0,80}\b(?:android|ios)\b|\b(?:android|ios)\b.{0,80}\b(?:application|app)\b/i;
const WEB_APPLICATION_PATTERN =
  /\b(?:web application|web app|web-based application|saas|internal application|internal app|client portal|admin portal|browser-based)\b/i;
const WEBSITE_PATTERN =
  /\b(?:website|web site|online shopping|e-commerce website|online store|shopping site)\b/i;
const GENERAL_EVENT_PATTERN =
  /\b(?:events?|workshops?|conferences?|awareness programs?|seminars?|festivals?|community gatherings?)\b/i;

const WEBSITE_CHECKLIST = [
  "User roles and permissions",
  "Authentication",
  "Core workflows",
  "Data model and persistence",
  "Integrations and notifications",
  "Admin tools",
  "Security and deployment",
];

const MOBILE_CHECKLIST = [
  "Android and iOS targets",
  "Device capabilities",
  "Offline behaviour",
  "Push notifications",
  "App-store release",
  "Backend and authentication",
  "Privacy and analytics",
];

const AI_ML_CHECKLIST = [
  "Dataset and data sources",
  "Model selection and training",
  "Evaluation metrics and accuracy target",
  "Confidence score and explainability",
  "Inference performance and deployment",
  "Input validation and data preprocessing",
  "Model updates and monitoring",
];

const IOT_BASE_CHECKLIST = [
  "Microcontrollers and hardware components",
  "Sensor types and placement",
  "Device integration",
  "Connectivity and offline behaviour",
  "Power consumption and backup",
  "Safety and installation requirements",
  "Mobile monitoring and remote control",
  "Maintenance and firmware updates",
];

const SMART_HOME_CHECKLIST = [
  "Microcontrollers and hardware components",
  "Sensor types and placement",
  "Appliance and device integration",
  "Connectivity and offline behaviour",
  "Power consumption and backup",
  "Electrical safety and installation requirements",
  "Mobile monitoring and remote control",
  "Maintenance and firmware updates",
];

const AGRICULTURE_IOT_CHECKLIST = [
  "Microcontrollers and hardware components",
  "Sensor and camera types and field placement",
  "Animal, crop, or threat detection targets",
  "Field connectivity and offline behaviour",
  "Power source and backup for field equipment",
  "Weatherproofing, safety, and installation",
  "Mobile alerts and field monitoring",
  "Remote maintenance and firmware updates",
];

const GENERAL_PROJECT_CHECKLIST = [
  "Objectives and expected outcomes",
  "Target audience and participants",
  "Activities and deliverables",
  "Venue, resources, and logistics",
  "Budget and funding",
  "Timeline and milestones",
  "Responsibilities and coordination",
  "Success criteria",
];

const GENERAL_SOFTWARE_CHECKLIST = [
  "Users and roles",
  "Primary workflows",
  "Inputs and outputs",
  "Data storage",
  "Integrations",
  "Security",
  "Deployment and maintenance",
];

export function resolveProjectType(
  projectRequest: string,
  selectedProjectType: ProjectType
): ProjectType {
  if (AI_ML_PROJECT_PATTERN.test(projectRequest)) return "AI/ML Project";

  const isAgricultureHardwareRequest =
    AGRICULTURE_HARDWARE_CONTEXT.test(projectRequest) &&
    HARDWARE_SIGNAL.test(projectRequest) &&
    MONITORING_SIGNAL.test(projectRequest);
  const isConnectedHardwareRequest =
    CONNECTED_HARDWARE_PATTERN.test(projectRequest) &&
    CONNECTIVITY_PATTERN.test(projectRequest);
  if (
    IOT_PROJECT_PATTERN.test(projectRequest) ||
    isAgricultureHardwareRequest ||
    isConnectedHardwareRequest
  ) {
    return "IoT/Hardware";
  }

  if (MOBILE_APPLICATION_PATTERN.test(projectRequest)) {
    return "Mobile application";
  }
  if (WEB_APPLICATION_PATTERN.test(projectRequest)) {
    return "Web application";
  }
  if (WEBSITE_PATTERN.test(projectRequest)) return "Website";

  if (GENERAL_EVENT_PATTERN.test(projectRequest)) return "General Project";
  return selectedProjectType;
}

export function getProjectTypeChecklist(
  projectType: ProjectType,
  projectRequest: string
): string[] {
  switch (projectType) {
    case "Website":
    case "Web application":
      return WEBSITE_CHECKLIST;
    case "Mobile application":
      return MOBILE_CHECKLIST;
    case "AI/ML Project":
      return AI_ML_CHECKLIST;
    case "IoT/Hardware":
      if (/\b(?:smart home|home automation)\b/i.test(projectRequest)) {
        return SMART_HOME_CHECKLIST;
      }
      if (AGRICULTURE_CHECKLIST_CONTEXT.test(projectRequest)) {
        return AGRICULTURE_IOT_CHECKLIST;
      }
      return IOT_BASE_CHECKLIST;
    case "General Project":
      return GENERAL_PROJECT_CHECKLIST;
    case "General software":
      return GENERAL_SOFTWARE_CHECKLIST;
  }
}
