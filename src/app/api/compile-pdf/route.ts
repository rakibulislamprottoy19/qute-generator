import { NextRequest, NextResponse } from "next/server";
import { promisify } from "util";
import { execFile } from "child_process";
import fs from "fs/promises";
import path from "path";
import { existsSync } from "fs";

const execFileAsync = promisify(execFile);

export async function POST(req: NextRequest) {
  try {
    const { latex } = await req.json();
    if (!latex) {
      return NextResponse.json({ error: "No LaTeX content provided" }, { status: 400 });
    }

    // Determine paths
    const projectRoot = path.resolve(process.cwd());
    const tempDir = path.join(projectRoot, "tmp");
    const binDir = path.join(projectRoot, "bin");
    const tectonicPath = path.join(binDir, "tectonic.exe");

    // Ensure directories exist
    await fs.mkdir(tempDir, { recursive: true });

    // Generate unique file names
    const fileId = `quote_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const texFilePath = path.join(tempDir, `${fileId}.tex`);
    const pdfFilePath = path.join(tempDir, `${fileId}.pdf`);

    // Write LaTeX content to file (using UTF-8)
    await fs.writeFile(texFilePath, latex, "utf8");

    try {
      // Execute Tectonic compiler
      // Tectonic automatically downloads packages as needed from its default URL
      await execFileAsync(tectonicPath, [
        texFilePath,
        "--outdir",
        tempDir
      ]);

      // Check if PDF was successfully created
      if (!existsSync(pdfFilePath)) {
        throw new Error("Compilation completed, but PDF file was not generated.");
      }

      // Read PDF content
      const pdfBuffer = await fs.readFile(pdfFilePath);

      // Clean up temporary files in background
      Promise.all([
        fs.unlink(texFilePath).catch(() => {}),
        fs.unlink(pdfFilePath).catch(() => {})
      ]);

      // Return PDF binary stream
      return new NextResponse(pdfBuffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${fileId}.pdf"`,
        },
      });

    } catch (compileError: any) {
      console.error("Tectonic compilation error:", compileError);
      
      // Capture error logs (Tectonic prints details to stderr/stdout on failure)
      const errorLog = compileError.stdout || compileError.stderr || compileError.message || "Unknown compile error";

      // Clean up the .tex file
      await fs.unlink(texFilePath).catch(() => {});
      // Clean up PDF if it was partially generated
      await fs.unlink(pdfFilePath).catch(() => {});

      return NextResponse.json({
        error: "LaTeX compilation failed",
        details: errorLog
      }, { status: 422 });
    }

  } catch (err: any) {
    console.error("Server API Error:", err);
    return NextResponse.json({ error: "Internal server error", details: err.message }, { status: 500 });
  }
}
