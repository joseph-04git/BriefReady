import { describe, expect, it } from "vitest";
import {
  getProjectTypeChecklist,
  resolveProjectType,
} from "@/lib/project-type";

describe("resolveProjectType", () => {
  it.each([
    [
      "A smart home automation system connects sensors and appliances over Wi-Fi.",
      "IoT/Hardware",
    ],
    [
      "Build a student attendance application supporting Android.",
      "Mobile application",
    ],
    [
      "Build a fake news detection system using machine learning with a web interface.",
      "AI/ML Project",
    ],
    [
      "Create an online shopping website for customers to buy products.",
      "Website",
    ],
    [
      "Build a client portal where staff manage customer orders.",
      "Web application",
    ],
    [
      "Organize a college technology awareness event for students.",
      "General Project",
    ],
  ] as const)("classifies %s as %s", (request, expectedType) => {
    expect(resolveProjectType(request, "General Project")).toBe(expectedType);
  });

  it("routes agriculture sensor detection requests to IoT/Hardware", () => {
    const request =
      "An agriculture protection system uses field sensors and cameras for animal detection and mobile monitoring.";

    expect(resolveProjectType(request, "Website")).toBe("IoT/Hardware");
  });

  it("does not default an unspecified software request to Website", () => {
    expect(
      resolveProjectType(
        "Build a system for staff to organize their work and share updates.",
        "General Project"
      )
    ).toBe("General Project");
  });

  it("keeps ordinary websites and explicitly selected fallback types", () => {
    expect(
      resolveProjectType("Build a portfolio website with three pages.", "Website")
    ).toBe("Website");
    expect(
      resolveProjectType("Build a portfolio.", "General software")
    ).toBe("General software");
  });
});

describe("getProjectTypeChecklist", () => {
  it("uses the distinct AI/ML and general event checklists", () => {
    expect(getProjectTypeChecklist("AI/ML Project", "").join(" ")).toContain(
      "Dataset and data sources"
    );
    expect(getProjectTypeChecklist("General Project", "").join(" ")).toContain(
      "Venue, resources, and logistics"
    );
  });

  it("does not mix agriculture and smart-home-specific checklist items", () => {
    const smartHomeChecklist = getProjectTypeChecklist(
      "IoT/Hardware",
      "A smart home automation system connects sensors and appliances over Wi-Fi."
    );
    const agricultureChecklist = getProjectTypeChecklist(
      "IoT/Hardware",
      "Agriculture sensors and cameras detect animals in fields."
    );

    expect(smartHomeChecklist.join(" ")).toContain("Appliance and device integration");
    expect(smartHomeChecklist.join(" ")).not.toContain("Animal, crop, or threat");
    expect(agricultureChecklist.join(" ")).toContain("Animal, crop, or threat");
    expect(agricultureChecklist.join(" ")).not.toContain("Appliance and device");
  });

  it("uses website and web-application scope areas for both web types", () => {
    const websiteChecklist = getProjectTypeChecklist("Website", "");
    const webAppChecklist = getProjectTypeChecklist("Web application", "");

    expect(websiteChecklist).toEqual(webAppChecklist);
    expect(websiteChecklist).toContain("Authentication");
  });
});
