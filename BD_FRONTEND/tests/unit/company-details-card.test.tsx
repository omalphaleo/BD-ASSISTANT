/**
 * Component tests for the Company details card of the Email structures page (T-526).
 *
 * Needed so the card's rules cannot regress unnoticed: the six values show, an admin's Save stays
 * disabled until something changes and then sends the complete set with the version the GET
 * returned, a 422 message lands under its field, a 409 offers a Reload that refetches, and a
 * non-admin sees the same card read-only with no Save. The generated API client is faked, so
 * no request is sent; all values are synthetic. Permissions stay on the server.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CompanyDetailsCard from "@/components/content/CompanyDetailsCard";

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), preview: vi.fn() }));

vi.mock("@/lib/content/api", () => ({
  getCompanyProfileContentCompanyProfileGet: mocks.get,
  updateCompanyProfileContentCompanyProfilePut: mocks.put,
  previewSignatureSignaturePreviewGet: mocks.preview,
}));

const ok = (data: unknown) => ({ data, response: { status: 200 } });
const failure = (status: number, error: unknown = {}) => ({ error, response: { status } });

const profile = {
  website: "https://alphaleo.tech/",
  linkedin_url: "https://www.linkedin.com/company/alphaleo/home/",
  logo_url: "https://alphaleo.tech/logo.png",
  location: "Hyderabad, Telangana",
  tagline: "",
  default_title: "",
  version: 3,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.get.mockResolvedValue(ok(profile));
  mocks.preview.mockResolvedValue(ok({ html_body: "<p>Ada</p>", text_body: "Ada", own_job_title: "Business Analyst" }));
});

describe("Company details card", () => {
  it("renders the title, the note and the six values", async () => {
    render(<CompanyDetailsCard isAdmin />);

    expect(await screen.findByRole("heading", { name: "Company details" })).toBeInTheDocument();
    expect(
      screen.getByText("Used in the email signature. Changes apply to emails sent from now on."),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText("Website")).toHaveValue(profile.website);
    expect(screen.getByLabelText("LinkedIn page")).toHaveValue(profile.linkedin_url);
    expect(screen.getByLabelText("Logo image link")).toHaveValue(profile.logo_url);
    expect(screen.getByLabelText("Location")).toHaveValue(profile.location);
    expect(screen.getByLabelText("Tagline")).toHaveValue("");
    expect(screen.getByLabelText("Default job title")).toHaveValue("");
    expect(screen.getAllByText(/^Must start with https:\/\//)).toHaveLength(2);
  });

  it("shows a 96px logo preview with the Alphaleo logo alt text, and a note if it fails", async () => {
    render(<CompanyDetailsCard isAdmin />);

    const image = await screen.findByAltText("Alphaleo logo");
    expect(image).toHaveAttribute("src", profile.logo_url);
    expect(image).toHaveAttribute("width", "96");

    fireEvent.error(image);
    expect(await screen.findByText("The logo could not be shown.")).toBeInTheDocument();
  });

  it("gives an admin a Save button that stays disabled until a value changes", async () => {
    const user = userEvent.setup();
    render(<CompanyDetailsCard isAdmin />);
    const save = await screen.findByRole("button", { name: "Save company details" });
    expect(save).toBeDisabled();

    await user.type(screen.getByLabelText("Tagline"), "Simple CRM");

    expect(save).toBeEnabled();
  });

  it("saves the complete set with the version the GET returned and confirms", async () => {
    const user = userEvent.setup();
    mocks.put.mockResolvedValue(ok({ ...profile, tagline: "Simple CRM", version: 4 }));
    render(<CompanyDetailsCard isAdmin />);
    await user.type(await screen.findByLabelText("Tagline"), "Simple CRM");

    await user.click(screen.getByRole("button", { name: "Save company details" }));

    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    expect(mocks.put).toHaveBeenCalledWith({
      body: {
        website: profile.website,
        linkedin_url: profile.linkedin_url,
        logo_url: profile.logo_url,
        location: profile.location,
        tagline: "Simple CRM",
        default_title: "",
        version: 3,
      },
    });
    expect(await screen.findByText("Company details saved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save company details" })).toBeDisabled();
  });

  it("shows a 422 message under the matching field", async () => {
    const user = userEvent.setup();
    mocks.put.mockResolvedValue(
      failure(422, { detail: "The website must be a web address that starts with https://." }),
    );
    render(<CompanyDetailsCard isAdmin />);
    const website = await screen.findByLabelText("Website");
    await user.clear(website);
    await user.type(website, "http://alphaleo.tech/");

    await user.click(screen.getByRole("button", { name: "Save company details" }));

    const message = await screen.findByText(/The website must be a web address/);
    expect(message).toHaveAttribute("id", expect.stringContaining("note"));
    expect(website).toHaveAttribute("aria-invalid", "true");
  });

  it("on a 409 shows the reload message and Reload fetches the details again", async () => {
    const user = userEvent.setup();
    mocks.put.mockResolvedValue(failure(409, { detail: "stale" }));
    render(<CompanyDetailsCard isAdmin />);
    await user.type(await screen.findByLabelText("Tagline"), "Mine");
    await user.click(screen.getByRole("button", { name: "Save company details" }));
    expect(
      await screen.findByText("These details were changed by someone else. Reload and try again."),
    ).toBeInTheDocument();
    mocks.get.mockResolvedValue(ok({ ...profile, tagline: "Theirs", version: 4 }));

    await user.click(screen.getByRole("button", { name: "Reload" }));

    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText("Tagline")).toHaveValue("Theirs");
    expect(screen.queryByText(/changed by someone else/)).not.toBeInTheDocument();
  });

  it("shows a non-admin the same card read-only, without Save", async () => {
    render(<CompanyDetailsCard isAdmin={false} />);

    const website = await screen.findByLabelText("Website");
    expect(website).toBeDisabled();
    expect(screen.getByLabelText("Default job title")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.getByText("Only an admin can change these details.")).toBeInTheDocument();
  });

  it("shows the server's refusal with Try again when the details cannot be loaded", async () => {
    const user = userEvent.setup();
    mocks.get.mockResolvedValueOnce(failure(500));
    render(<CompanyDetailsCard isAdmin />);

    expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByLabelText("Website")).toHaveValue(profile.website);
  });
});

describe("the sender's own signature details (T-742)", () => {
  it("Default job title explains it is only a backup, and shows the user's own title with a link", async () => {
    render(<CompanyDetailsCard isAdmin />);

    expect(
      await screen.findByText(
        "Used only when the sender has no job title in My Profile. If both are empty, this line is left out.",
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Your job title: Business Analyst/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveAttribute("href", "/profile");
  });

  it("says so when the user has no job title in My Profile", async () => {
    mocks.preview.mockResolvedValue(ok({ html_body: "<p>Ada</p>", text_body: "Ada", own_job_title: null }));
    render(<CompanyDetailsCard isAdmin />);

    expect(await screen.findByText(/You have not added a job title in/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveAttribute("href", "/profile");
  });

  it("the Your signature preview card is read-only, in a sandboxed frame, and only where asked for", async () => {
    const { unmount } = render(<CompanyDetailsCard isAdmin withSignaturePreview />);

    expect(await screen.findByRole("heading", { name: "Your signature preview" })).toBeInTheDocument();
    const frame = await screen.findByTitle("Your signature preview");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).toHaveAttribute("srcdoc", "<p>Ada</p>");
    unmount();

    render(<CompanyDetailsCard isAdmin />);
    await screen.findByText(/Your job title:/);
    expect(screen.queryByRole("heading", { name: "Your signature preview" })).not.toBeInTheDocument();
  });

  it("the preview is read again after Save and when the window gets focus again", async () => {
    mocks.put.mockResolvedValue(ok({ ...profile, tagline: "New", version: 4 }));
    const user = userEvent.setup();
    render(<CompanyDetailsCard isAdmin withSignaturePreview />);
    await screen.findByTitle("Your signature preview");
    const before = mocks.preview.mock.calls.length;

    await user.type(await screen.findByLabelText("Tagline"), "New");
    await user.click(screen.getByRole("button", { name: "Save company details" }));
    await waitFor(() => expect(mocks.preview.mock.calls.length).toBeGreaterThan(before));

    const afterSave = mocks.preview.mock.calls.length;
    fireEvent.focus(window);
    await waitFor(() => expect(mocks.preview.mock.calls.length).toBeGreaterThan(afterSave));
  });
});
