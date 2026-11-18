import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";
import { promises as fs } from "fs";
import path from "path";

export const runtime = "nodejs";

const UPLOAD_DIR = "/home/z/my-project/uploads";

const DOCUMENT_TYPES: Record<string, string> = {
  resume: "hasResume",
  ssn: "hasSSN",
  dl: "hasDL",
  covid: "hasCovid",
  certificate: "hasCertificate",
  license: "hasLicense",
  references: "hasReferences",
  skill_checklist: "hasSkillChecklist",
  submittal_packet: "hasResume",
  other: "hasResume",
};

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const docType = formData.get("doc_type") as string;

  if (!file || !docType) {
    return Response.json({ detail: "File and doc_type required" }, { status: 400 });
  }

  if (!DOCUMENT_TYPES[docType]) {
    return Response.json({ detail: `Invalid doc_type: ${docType}` }, { status: 400 });
  }

  try {
    // Ensure upload directory exists
    const dir = path.join(UPLOAD_DIR, id, docType);
    await fs.mkdir(dir, { recursive: true });

    // Save file to disk
    const fileName = file.name;
    const filePath = path.join(dir, fileName);
    const bytes = await file.arrayBuffer();
    await fs.writeFile(filePath, Buffer.from(bytes));

    const storageKey = `${id}/${docType}/${fileName}`;
    const fileSize = file.size;

    // Extra fields
    const certType = (formData.get("cert_type") as string) || null;
    const licenseNumber = (formData.get("license_number") as string) || null;
    const expiryMonth = (formData.get("expiry_month") as string) || null;
    const expiryYear = (formData.get("expiry_year") as string) || null;
    const note = (formData.get("note") as string) || null;

    let expiryDate: Date | null = null;
    if (expiryMonth && expiryYear) {
      expiryDate = new Date(parseInt(expiryYear), parseInt(expiryMonth) - 1, 1);
    }

    // Create file record
    const fileRecord = await db.file.create({
      data: {
        organizationId: user.organizationId,
        candidateId: id,
        ownerId: user.id,
        fileName,
        storageKey,
        storageProvider: "local",
        contentType: file.type || "application/octet-stream",
        sizeBytes: fileSize,
        kind: docType,
      },
    });

    // Update candidate flags
    const updateData: Record<string, unknown> = { profileUpdatedAt: new Date() };
    const flagField = DOCUMENT_TYPES[docType];
    if (flagField) updateData[flagField] = true;

    if (docType === "ssn" && licenseNumber) {
      updateData.ssnLastFour = licenseNumber.slice(-4);
      updateData.ssnFull = licenseNumber;
    }
    if (docType === "license" && expiryDate) updateData.licenseExpiry = expiryDate;
    if (docType === "dl" && expiryDate) updateData.dlExpiry = expiryDate;
    if (docType === "certificate" && expiryDate) updateData.certExpiry = expiryDate;

    await db.candidate.update({ where: { id }, data: updateData });

    return Response.json({
      id: fileRecord.id,
      file_name: fileName,
      doc_type: docType,
      uploaded_by: `${user.firstName} ${user.lastName}`,
      cert_type: certType,
      license_number: licenseNumber,
      expiry_date: expiryDate,
      note,
      storage_key: storageKey,
    }, { status: 201 });
  } catch (e) {
    console.error("Upload error:", e);
    return Response.json({ detail: e instanceof Error ? e.message : "Upload failed" }, { status: 500 });
  }
}
