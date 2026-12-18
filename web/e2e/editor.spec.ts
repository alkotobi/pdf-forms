import { readFile } from "node:fs/promises";
import { expect, test, type Locator } from "@playwright/test";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  rgb,
} from "pdf-lib";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3mAAAAAElFTkSuQmCC",
  "base64",
);

async function setColorInput(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((input, nextValue) => {
    const element = input as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setValue?.call(element, nextValue);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function makeSamplePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  return Buffer.from(await doc.save());
}

async function makePdfWithCenterMark(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  page.drawRectangle({ x: 100, y: 100, width: 200, height: 200, color: rgb(0, 0, 0) });
  return Buffer.from(await doc.save());
}

async function makeSamplePdfWithExistingField(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const field = doc.getForm().createTextField("existing_name");
  field.setText("Ada Lovelace");
  field.enableReadOnly();
  field.addToPage(page, { x: 60, y: 680, width: 300, height: 30, borderWidth: 1 });

  // Some producers keep the AcroForm field and the page widget as separate
  // objects and omit /P, so the widget cannot be found by object identity.
  const widget = field.acroField.getWidgets()[0];
  if (!widget) throw new Error("missing fixture widget");
  widget.dict.delete(PDFName.of("P"));
  const rect = widget.getRectangle();
  const separateWidget = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "Widget",
      Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
      T: "existing_name",
      FT: "Tx",
      V: "Ada Lovelace",
    }),
  );
  const annotations = page.node.Annots();
  if (!annotations) throw new Error("missing page annotations");
  annotations.remove(0);
  annotations.push(separateWidget);

  return Buffer.from(await doc.save());
}

test("edits and exports an existing source field", async ({ page }) => {
  const pdf = await makeSamplePdfWithExistingField();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "existing.pdf", mimeType: "application/pdf", buffer: pdf });

  await expect(page.getByTestId("page-1")).toBeVisible();
  const existing = page.locator('[data-field-name="existing_name"]');
  await expect(existing).toBeVisible();
  await existing.click();

  const inspector = page.getByTestId("inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText("Existing field");
  await expect(page.getByTestId("source-field-name")).toHaveValue("existing_name");
  await expect(page.getByTestId("source-field-value")).toHaveText("Ada Lovelace");
  await expect(page.getByTestId("delete-field")).toHaveCount(0);

  await page.keyboard.press("Delete");
  await expect(existing).toHaveCount(1);

  await page.getByTestId("source-field-name").fill("renamed_existing");
  await page.getByTestId("source-field-name").press("Enter");
  await expect(page.locator('[data-field-name="renamed_existing"]')).toBeVisible();

  await page.getByTestId("field-type").selectOption("multiline");
  await page.getByTestId("field-font-family").selectOption("Times");
  await page.getByTestId("field-font-bold").check();
  await page.getByTestId("field-font-italic").check();
  await page.getByTestId("field-font-size").fill("9");
  await page.getByTestId("field-border-width").fill("3");
  await setColorInput(page.getByTestId("field-border-color"), "#ff0000");
  await setColorInput(page.getByTestId("field-background-color"), "#00ff00");
  await setColorInput(page.getByTestId("field-text-color"), "#0000ff");
  await page.getByTestId("field-required").check();

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-pdf").click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("download has no path");

  const bytes = await readFile(path);
  const exported = await PDFDocument.load(bytes);
  const form = exported.getForm();
  expect(form.getFields().map((field) => field.getName())).toEqual(["renamed_existing"]);

  const text = form.getTextField("renamed_existing");
  expect(text.getText()).toBe("Ada Lovelace");
  expect(text.isMultiline()).toBe(true);
  expect(text.isRequired()).toBe(true);
  expect(text.isReadOnly()).toBe(true);

  const widget = text.acroField.getWidgets()[0];
  expect(widget?.getBorderStyle()?.getWidth()).toBe(3);
  expect(widget?.getAppearanceCharacteristics()?.getBorderColor()).toEqual([1, 0, 0]);
  expect(widget?.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([0, 1, 0]);
  expect(text.acroField.getDefaultAppearance()).toContain("0 0 1 rg");
  expect(text.acroField.getDefaultAppearance()).toContain("9 Tf");
  expect(text.acroField.getDefaultAppearance()).toContain("/Times-BoldItalic");

  const annotations = exported.getPage(0).node.Annots();
  const annotation = annotations?.lookup(0);
  if (!(annotation instanceof PDFDict)) throw new Error("missing exported page annotation");
  const annotationName = annotation.lookup(PDFName.of("T"));
  if (!(annotationName instanceof PDFString || annotationName instanceof PDFHexString)) {
    throw new Error("missing exported annotation name");
  }
  expect(annotationName.decodeText()).toBe("renamed_existing");
  expect(annotation.lookup(PDFName.of("Ff"))?.toString()).toBe(
    text.acroField.dict.lookup(PDFName.of("Ff"))?.toString(),
  );
});

test("creates a blank PDF and exports a page background", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  await page.getByTestId("new-pdf").click();
  await expect(page.getByTestId("page-1")).toBeVisible();
  await expect(page.getByTestId("page-inspector")).toContainText("Page 1");

  await setColorInput(page.getByTestId("page-background-color"), "#00ff00");
  await expect(page.locator(".page-surface").first()).toHaveCSS(
    "background-color",
    "rgb(0, 255, 0)",
  );
  await page.getByTestId("undo").click();
  await expect(page.locator(".page-surface").first()).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await page.getByTestId("redo").click();
  await expect(page.locator(".page-surface").first()).toHaveCSS(
    "background-color",
    "rgb(0, 255, 0)",
  );
  await page.getByTestId("page-image-input").setInputFiles({
    name: "background.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByTestId("remove-page-image")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-pdf").click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("download has no path");

  const bytes = await readFile(path);
  const exported = await PDFDocument.load(bytes);
  expect(exported.getPageCount()).toBe(1);
  expect(exported.getPage(0).getSize()).toEqual({ width: 612, height: 792 });

  const contents = exported.getPage(0).node.Contents();
  if (!(contents instanceof PDFArray)) throw new Error("missing page contents");
  const first = contents.lookup(0);
  if (!(first instanceof PDFRawStream)) throw new Error("missing background stream");
  const operators = new TextDecoder().decode(decodePDFRawStream(first).decode());
  expect(operators).toContain("0 1 0 rg");
  expect(operators).toContain("/Image");

  const xObjects = exported.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
  expect(xObjects?.keys()).toHaveLength(1);
});

test("place a text field and export a fillable PDF", async ({ page }) => {
  const pdf = await makeSamplePdf();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });

  await expect(page.getByTestId("page-1")).toBeVisible();
  const overlay = page.getByTestId("page-overlay-1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no bounding box");

  await page.getByTestId("tool-text").click();
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 120, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByTestId("inspector")).toBeVisible();
  await expect(page.locator("[data-field-name]")).toHaveCount(1);
  await expect(page.getByTestId("field-border-width")).toHaveValue("0");

  // Arrow keys nudge the selected field by 1pt (10pt with Shift) and coalesce
  // into one undo step; the overlay is the page's displayed size in points.
  const placed = page.locator('[data-field-name="text_1"]');
  const scale = box.width / 600;
  const beforeNudge = await placed.boundingBox();
  if (!beforeNudge) throw new Error("field has no bounding box");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  const nudged = await placed.boundingBox();
  if (!nudged) throw new Error("nudged field has no bounding box");
  expect((nudged.x - beforeNudge.x) / scale).toBeCloseTo(1, 0);
  expect((nudged.y - beforeNudge.y) / scale).toBeCloseTo(10, 0);

  await page.getByTestId("undo").click();
  const restored = await placed.boundingBox();
  if (!restored) throw new Error("restored field has no bounding box");
  expect((restored.x - beforeNudge.x) / scale).toBeCloseTo(0, 0);
  expect((restored.y - beforeNudge.y) / scale).toBeCloseTo(0, 0);

  await page.getByTestId("field-border-width").fill("2");
  await setColorInput(page.getByTestId("field-border-color"), "#ff0000");

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-pdf").click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("download has no path");

  const bytes = await readFile(path);
  const exported = await PDFDocument.load(bytes);
  const fields = exported.getForm().getFields();
  expect(fields.map((field) => field.getName())).toEqual(["text_1"]);

  const widget = exported.getForm().getTextField("text_1").acroField.getWidgets()[0];
  expect(widget?.getRectangle().width ?? 0).toBeGreaterThan(10);
  expect(widget?.getBorderStyle()?.getWidth()).toBe(2);
  expect(widget?.getAppearanceCharacteristics()?.getBorderColor()).toEqual([1, 0, 0]);
});

test("makes a field background transparent and exports it", async ({ page }) => {
  const pdf = await makeSamplePdf();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });

  await expect(page.getByTestId("page-1")).toBeVisible();
  const overlay = page.getByTestId("page-overlay-1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no bounding box");

  await page.getByTestId("tool-text").click();
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 120, { steps: 8 });
  await page.mouse.up();

  const transparent = page.getByTestId("field-background-transparent");
  await expect(transparent).toBeVisible();
  await expect(transparent).not.toBeChecked();
  await transparent.check();
  await expect(transparent).toBeChecked();
  await expect(page.getByTestId("field-background-color")).toBeDisabled();

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-pdf").click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("download has no path");

  const bytes = await readFile(path);
  const exported = await PDFDocument.load(bytes);
  const widget = exported.getForm().getTextField("text_1").acroField.getWidgets()[0];
  expect(widget?.getAppearanceCharacteristics()?.getBackgroundColor()).toBeUndefined();
});

test("shows page background color and image in the editor immediately", async ({ page }) => {
  const pdf = await makePdfWithCenterMark();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "marked.pdf", mimeType: "application/pdf", buffer: pdf });

  await expect(page.getByTestId("page-1")).toBeVisible();
  const canvas = page.locator(".page-canvas").first();

  const centerAlpha = () =>
    canvas.evaluate((element) => {
      const source = element as HTMLCanvasElement;
      const context = source.getContext("2d");
      if (!context) throw new Error("missing 2d context");
      return context.getImageData(source.width / 2, source.height / 2, 1, 1).data[3];
    });
  const cornerAlpha = () =>
    canvas.evaluate((element) => {
      const source = element as HTMLCanvasElement;
      const context = source.getContext("2d");
      if (!context) throw new Error("missing 2d context");
      return context.getImageData(2, 2, 1, 1).data[3];
    });

  await expect.poll(centerAlpha).toBe(255);
  expect(await cornerAlpha()).toBe(0);

  await setColorInput(page.getByTestId("page-background-color"), "#00ff00");
  await expect(page.locator(".page-surface").first()).toHaveCSS(
    "background-color",
    "rgb(0, 255, 0)",
  );

  await page.getByTestId("page-image-input").setInputFiles({
    name: "background.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByTestId("remove-page-image")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".page-surface")
        .first()
        .evaluate((element) => {
          return getComputedStyle(element).backgroundImage;
        }),
    )
    .toContain("blob:");

  expect(await cornerAlpha()).toBe(0);
});

test("undo, redo, copy, and paste text fields", async ({ page }) => {
  const pdf = await makeSamplePdf();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });

  await expect(page.getByTestId("page-1")).toBeVisible();
  const overlay = page.getByTestId("page-overlay-1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no bounding box");

  await page.getByTestId("tool-text").click();
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 120, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator("[data-field-name]")).toHaveCount(1);
  await expect(page.locator('[data-field-name="text_1"]')).toHaveCount(1);

  await page.getByTestId("copy-field").click();
  await page.getByTestId("paste-field").click();
  await expect(page.locator("[data-field-name]")).toHaveCount(2);
  await expect(page.locator('[data-field-name="text_1_2"]')).toHaveCount(1);

  await page.getByTestId("undo").click();
  await expect(page.locator("[data-field-name]")).toHaveCount(1);
  await page.getByTestId("undo").click();
  await expect(page.locator("[data-field-name]")).toHaveCount(0);

  await page.getByTestId("redo").click();
  await expect(page.locator('[data-field-name="text_1"]')).toHaveCount(1);
  await page.getByTestId("redo").click();
  await expect(page.locator('[data-field-name="text_1_2"]')).toHaveCount(1);
});

test("preview mode fills values and renders linked QR barcode", async ({ page }) => {
  const pdf = await makeSamplePdf();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByTestId("page-1")).toBeVisible();

  const overlay = page.getByTestId("page-overlay-1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no bounding box");

  await page.getByTestId("tool-text").click();
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 120, { steps: 8 });
  await page.mouse.up();
  await page.getByTestId("field-name").fill("invoice_no");
  await page.getByTestId("field-name").press("Enter");

  await page.getByTestId("tool-barcode").click();
  await page.mouse.move(box.x + 300, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 200, { steps: 8 });
  await page.mouse.up();
  await page.getByTestId("barcode-format").selectOption("code128");
  await page.getByTestId("barcode-source-field").selectOption({ label: "invoice_no (page 1)" });

  await page.getByTestId("mode-preview").click();
  await expect(page.getByTestId("mode-preview")).toHaveClass(/is-active/);

  const textInput = page.locator('[data-testid^="preview-field-"]');
  await textInput.fill("INV-42");
  const barcode = page.locator('[data-testid^="preview-barcode-"]');
  await expect(barcode).toHaveAttribute("data-barcode-value", "INV-42");
  await expect(barcode).toHaveAttribute("data-barcode-format", "code128");
  await expect(barcode.locator("svg")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("save-filled-pdf").click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("download has no path");
  const bytes = await readFile(path);
  const exported = await PDFDocument.load(bytes);
  expect(exported.getForm().getFields()).toHaveLength(0);
});

test("prompts before discarding unsaved changes when creating a new PDF", async ({ page }) => {
  const pdf = await makeSamplePdf();

  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-pdf").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByTestId("page-1")).toBeVisible();

  const overlay = page.getByTestId("page-overlay-1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no bounding box");

  await page.getByTestId("tool-text").click();
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 120, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("[data-field-name]")).toHaveCount(1);

  await page.getByTestId("new-pdf").click();
  const prompt = page.getByTestId("dirty-prompt");
  await expect(prompt).toBeVisible();

  await page.getByTestId("dirty-cancel").click();
  await expect(prompt).toBeHidden();
  await expect(page.locator("[data-field-name]")).toHaveCount(1);

  await page.getByTestId("new-pdf").click();
  await expect(page.getByTestId("dirty-prompt")).toBeVisible();
  await page.getByTestId("dirty-discard").click();
  await expect(page.getByTestId("dirty-prompt")).toBeHidden();
  await expect(page.getByTestId("page-1")).toBeVisible();
  await expect(page.locator("[data-field-name]")).toHaveCount(0);
});
