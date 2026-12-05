package com.bred.rms.repositories.supabase;

import com.fasterxml.jackson.databind.JsonNode;
import com.bred.rms.models.Project;
import com.bred.rms.models.Supplier;
import com.bred.rms.models.ReceiptMath;
import com.bred.rms.local.LocalAttachmentStore;
import com.bred.rms.models.Attachment;
import com.bred.rms.models.Receipt;
import com.bred.rms.models.ReceiptItem;
import com.bred.rms.models.ReceiptType;
import com.bred.rms.repositories.AttachmentException;
import com.bred.rms.repositories.AttachmentRules;
import com.bred.rms.repositories.RepositoryException;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import com.bred.rms.supabase.RestClient;
import com.bred.rms.supabase.SupabaseException;
import com.bred.rms.supabase.SupabaseHttp;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Imports an existing local data folder into the signed-in Supabase project. */
public final class SupabaseLocalDataImporter {
    private static final int ACTIVITY_BATCH_SIZE = 200;

    public record Result(int suppliers, int projects, int receipts, int attachments, int activityEntries, int localUsers) { }
    public record ExcelResult(int suppliersCreated, int projectsCreated, int receiptsImported, int receiptsSkipped) { }
    public record ImportIssue(String context, String message) { }

    public static final class ExcelPreview {
        private final ExcelPlan plan;
        private final List<ImportIssue> errors;
        private final List<String> duplicates;
        private final int suppliersToCreate;
        private final int projectsToCreate;

        private ExcelPreview(ExcelPlan plan, List<ImportIssue> errors, List<String> duplicates,
                             int suppliersToCreate, int projectsToCreate) {
            this.plan = plan;
            this.errors = List.copyOf(errors);
            this.duplicates = List.copyOf(duplicates);
            this.suppliersToCreate = suppliersToCreate;
            this.projectsToCreate = projectsToCreate;
        }

        public List<ImportIssue> errors() { return errors; }
        public List<String> duplicateReceipts() { return duplicates; }
        public int suppliersToCreate() { return suppliersToCreate; }
        public int projectsToCreate() { return projectsToCreate; }
        public int receiptsToImport() { return plan == null ? 0 : plan.receipts().size(); }
        public int receiptsToSkip() { return duplicates.size(); }
        public boolean valid() { return plan != null && errors.isEmpty(); }
    }

    public static final class DirectoryPreview {
        private final DirectoryPlan plan;
        private final List<ImportIssue> errors;
        private final List<ImportIssue> conflicts;
        private final int suppliersToCreate;
        private final int suppliersToUpdate;
        private final int projectsToCreate;
        private final int projectsToUpdate;
        private final int receiptsToCreate;
        private final int receiptsToUpdate;
        private final int attachmentsToCopy;
        private final int activityEntries;
        private final int localUsers;

        private DirectoryPreview(DirectoryPlan plan, List<ImportIssue> errors, List<ImportIssue> conflicts,
                                 int suppliersToCreate,
                                 int suppliersToUpdate, int projectsToCreate, int projectsToUpdate,
                                 int receiptsToCreate, int receiptsToUpdate, int attachmentsToCopy,
                                 int activityEntries, int localUsers) {
            this.plan = plan;
            this.errors = List.copyOf(errors);
            this.conflicts = List.copyOf(conflicts);
            this.suppliersToCreate = suppliersToCreate;
            this.suppliersToUpdate = suppliersToUpdate;
            this.projectsToCreate = projectsToCreate;
            this.projectsToUpdate = projectsToUpdate;
            this.receiptsToCreate = receiptsToCreate;
            this.receiptsToUpdate = receiptsToUpdate;
            this.attachmentsToCopy = attachmentsToCopy;
            this.activityEntries = activityEntries;
            this.localUsers = localUsers;
        }

        public List<ImportIssue> errors() { return errors; }
        public List<ImportIssue> conflicts() { return conflicts; }
        public List<ImportIssue> issues() {
            List<ImportIssue> all = new ArrayList<>(errors);
            all.addAll(conflicts);
            return List.copyOf(all);
        }
        public int suppliersToCreate() { return suppliersToCreate; }
        public int suppliersToUpdate() { return suppliersToUpdate; }
        public int projectsToCreate() { return projectsToCreate; }
        public int projectsToUpdate() { return projectsToUpdate; }
        public int receiptsToCreate() { return receiptsToCreate; }
        public int receiptsToUpdate() { return receiptsToUpdate; }
        public int attachmentsToCopy() { return attachmentsToCopy; }
        public int activityEntries() { return activityEntries; }
        public int localUsers() { return localUsers; }
        public boolean hasPlan() { return plan != null; }
        public boolean valid() { return plan != null && errors.isEmpty() && conflicts.isEmpty(); }
    }

    private final RestClient rest;
    private final SupabaseReceiptRepository receipts;
    private final SupabaseAttachmentStore cloudAttachments;
    private final SupabaseSupplierRepository suppliers;
    private final SupabaseProjectRepository projects;

    public SupabaseLocalDataImporter(RestClient rest, SupabaseReceiptRepository receipts,
                                     SupabaseAttachmentStore cloudAttachments) {
        this.rest = rest;
        this.receipts = receipts;
        this.cloudAttachments = cloudAttachments;
        this.suppliers = new SupabaseSupplierRepository(rest);
        this.projects = new SupabaseProjectRepository(rest);
    }

    /** Reads and validates a receipt workbook and records the cloud state used by its import plan. */
    public ExcelPreview previewExcel(Path workbookPath) {
        List<ExcelReceipt> rows;
        try {
            rows = readExcel(workbookPath);
        } catch (RepositoryException e) {
            String context = workbookPath == null || workbookPath.getFileName() == null
                    ? "Excel workbook" : workbookPath.getFileName().toString();
            return new ExcelPreview(null, List.of(new ImportIssue(context, e.getMessage())),
                    List.of(), 0, 0);
        }
        Map<String, Supplier> supplierByTin = new LinkedHashMap<>();
        for (Supplier supplier : suppliers.findAll()) supplierByTin.put(normalize(supplier.tin()), supplier);
        Map<String, Project> projectByCode = new LinkedHashMap<>();
        for (Project project : projects.findAll()) projectByCode.put(normalize(project.code()), project);
        Set<String> existingReceipts = new LinkedHashSet<>();
        for (Receipt receipt : receipts.findAll()) {
            existingReceipts.add(receiptKey(receipt.supplierId(), receipt.receiptNo()));
        }

        List<ExcelReceipt> importable = new ArrayList<>();
        List<String> duplicates = new ArrayList<>();
        for (ExcelReceipt row : rows) {
            String tinKey = normalize(row.supplierTin());
            Supplier supplier = supplierByTin.get(tinKey);
            if (supplier == null) {
                supplier = new Supplier(null, row.supplierName(), row.supplierTin(),
                        row.supplierAddress(), row.supplierContact());
                supplierByTin.put(tinKey, supplier);
            }

            if (supplier.id() != null) {
                String key = receiptKey(supplier.id(), row.receiptNo());
                if (!existingReceipts.add(key)) {
                    duplicates.add(row.receiptNo() + " (supplier TIN " + row.supplierTin() + ")");
                    continue;
                }
            }

            if (!row.projectCode().isBlank()) {
                String codeKey = normalize(row.projectCode());
                Project project = projectByCode.get(codeKey);
                if (project == null) {
                    project = new Project(null, row.projectName(), row.projectCode(), row.fundSource());
                    projectByCode.put(codeKey, project);
                }
            }
            importable.add(row);
        }
        int suppliersToCreate = (int) supplierByTin.values().stream().filter(s -> s.id() == null).count();
        int projectsToCreate = (int) projectByCode.values().stream().filter(p -> p.id() == null).count();
        ExcelPlan plan = new ExcelPlan(List.copyOf(importable), Map.copyOf(supplierByTin),
                Map.copyOf(projectByCode), List.copyOf(duplicates));
        return new ExcelPreview(plan, List.of(), duplicates, suppliersToCreate, projectsToCreate);
    }

    /** Imports exactly the workbook plan displayed by {@link #previewExcel(Path)}. */
    public ExcelResult importExcel(ExcelPreview preview) {
        if (preview == null || !preview.valid()) {
            throw new RepositoryException("Preview a valid Excel workbook before importing it.", false);
        }
        Map<String, Supplier> supplierByTin = new LinkedHashMap<>(preview.plan.suppliers());
        int createdSuppliers = 0;
        for (Map.Entry<String, Supplier> entry : supplierByTin.entrySet()) {
            if (entry.getValue().id() == null) {
                Supplier source = entry.getValue();
                entry.setValue(suppliers.save(new Supplier(null, source.businessName(), source.tin(),
                        source.address(), source.contactNumber())));
                createdSuppliers++;
            }
        }
        Map<String, Project> projectByCode = new LinkedHashMap<>(preview.plan.projects());
        int createdProjects = 0;
        for (Map.Entry<String, Project> entry : projectByCode.entrySet()) {
            if (entry.getValue().id() == null) {
                Project source = entry.getValue();
                entry.setValue(projects.save(new Project(null, source.name(), source.code(), source.fundSource())));
                createdProjects++;
            }
        }
        int importedReceipts = 0;
        for (ExcelReceipt row : preview.plan.receipts()) {
            Supplier supplier = supplierByTin.get(normalize(row.supplierTin()));
            Project project = row.projectCode().isBlank() ? null
                    : projectByCode.get(normalize(row.projectCode()));
            Receipt receipt = new Receipt(null, row.receiptNo(), row.date(), row.type(), supplier.id(),
                    project == null ? null : project.id(), row.items(), row.discount(), row.vat(),
                    row.additionalCharges(), List.of(), null, null, null);
            receipts.save(receipt);
            importedReceipts++;
        }
        return new ExcelResult(createdSuppliers, createdProjects, importedReceipts,
                preview.plan.duplicates().size());
    }

    /** Imports a workbook directly using the same planning path as the preview flow. */
    public ExcelResult importExcel(Path workbookPath) {
        ExcelPreview preview = previewExcel(workbookPath);
        if (!preview.valid()) {
            ImportIssue issue = preview.errors().get(0);
            throw new RepositoryException(issue.context() + ": " + issue.message(), false);
        }
        return importExcel(preview);
    }

    /** Writes a workbook with the supported columns and import guidance. */
    public static void writeExcelTemplate(Path target) throws IOException {
        try (Workbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("Receipts");
            Row headers = sheet.createRow(0);
            String[] columns = {"receipt_no", "date", "type", "supplier_name", "supplier_tin",
                    "supplier_address", "supplier_contact", "project_name", "project_code", "project_fund_source",
                    "item_description", "quantity", "unit_price", "discount", "vat", "additional_charges"};
            var headerStyle = workbook.createCellStyle();
            var bold = workbook.createFont();
            bold.setBold(true);
            headerStyle.setFont(bold);
            for (int i = 0; i < columns.length; i++) {
                Cell cell = headers.createCell(i);
                cell.setCellValue(columns[i]);
                cell.setCellStyle(headerStyle);
                sheet.setColumnWidth(i, Math.min(42 * 256, Math.max(14 * 256, columns[i].length() * 256)));
            }
            Sheet instructions = workbook.createSheet("Instructions");
            String[] notes = {
                    "Enter one row per line item. Repeat the receipt and supplier fields on every line of the same receipt.",
                    "Required columns: receipt_no, date, supplier_name, supplier_tin, item_description, quantity, unit_price.",
                    "Dates may be Excel date cells or yyyy-MM-dd text. Receipt types: Official Receipt, Sales Invoice, Cash Invoice, Delivery Receipt, Other.",
                    "Supplier TIN identifies an existing supplier; an unknown supplier is created from the workbook details.",
                    "Project fields are optional, but project_name and project_code must be supplied together.",
                    "Amounts are non-negative. Leave discount, vat, or additional_charges blank when they are zero.",
                    "This import includes receipt details and line items; it does not import scans or other attachments.",
                    "Receipts already in Cloud Database with the same supplier TIN and receipt number are skipped."
            };
            for (int i = 0; i < notes.length; i++) {
                Row row = instructions.createRow(i);
                row.createCell(0).setCellValue(notes[i]);
            }
            instructions.setColumnWidth(0, 115 * 256);
            try (OutputStream output = Files.newOutputStream(target)) {
                workbook.write(output);
            }
        }
    }

    private List<ExcelReceipt> readExcel(Path path) {
        if (path == null || !Files.isRegularFile(path)) {
            throw new RepositoryException("Select an Excel workbook to import.", false);
        }
        String fileName = path.getFileName().toString().toLowerCase(Locale.ROOT);
        if (!fileName.endsWith(".xlsx") && !fileName.endsWith(".xls")) {
            throw new RepositoryException("Choose an Excel workbook (.xlsx or .xls).", false);
        }
        try (InputStream input = Files.newInputStream(path); Workbook workbook = WorkbookFactory.create(input)) {
            Sheet sheet = workbook.getSheet("Receipts");
            if (sheet == null && workbook.getNumberOfSheets() > 0) sheet = workbook.getSheetAt(0);
            if (sheet == null || sheet.getPhysicalNumberOfRows() == 0) {
                throw new RepositoryException("The workbook has no receipt rows.", false);
            }
            DataFormatter formatter = new DataFormatter(Locale.ROOT);
            FormulaEvaluator evaluator = workbook.getCreationHelper().createFormulaEvaluator();
            Row headerRow = sheet.getRow(0);
            if (headerRow == null) throw new RepositoryException("The workbook is missing its header row.", false);
            Map<String, Integer> columns = new LinkedHashMap<>();
            for (Cell cell : headerRow) {
                String header = normalizeHeader(formatter.formatCellValue(cell, evaluator));
                if (!header.isBlank() && columns.putIfAbsent(header, cell.getColumnIndex()) != null) {
                    throw new RepositoryException("The workbook has a duplicate column: " + header + ".", false);
                }
            }
            String[] required = {"receipt_no", "date", "supplier_name", "supplier_tin",
                    "item_description", "quantity", "unit_price"};
            for (String column : required) {
                if (!columns.containsKey(normalizeHeader(column))) {
                    throw new RepositoryException("The workbook is missing the required column: " + column + ".", false);
                }
            }

            Map<String, ExcelReceipt> grouped = new LinkedHashMap<>();
            for (int rowIndex = 1; rowIndex <= sheet.getLastRowNum(); rowIndex++) {
                Row row = sheet.getRow(rowIndex);
                if (isBlank(row, formatter, evaluator)) continue;
                int rowNumber = rowIndex + 1;
                String receiptNo = cellText(row, columns, "receipt_no", formatter, evaluator);
                String tin = cellText(row, columns, "supplier_tin", formatter, evaluator);
                String supplierName = cellText(row, columns, "supplier_name", formatter, evaluator);
                if (receiptNo.isBlank()) throw excelError(rowNumber, "receipt_no is required.");
                if (tin.isBlank()) throw excelError(rowNumber, "supplier_tin is required.");
                if (supplierName.isBlank()) throw excelError(rowNumber, "supplier_name is required.");

                LocalDate date = excelDate(row, columns.get(normalizeHeader("date")), formatter, evaluator, rowNumber);
                ReceiptType type = excelType(cellText(row, columns, "type", formatter, evaluator), rowNumber);
                String projectName = cellText(row, columns, "project_name", formatter, evaluator);
                String projectCode = cellText(row, columns, "project_code", formatter, evaluator);
                String fundSource = cellText(row, columns, "project_fund_source", formatter, evaluator);
                if (projectName.isBlank() != projectCode.isBlank()
                        || (projectName.isBlank() && !fundSource.isBlank())) {
                    throw excelError(rowNumber, "project_name and project_code must both be filled in or both be blank.");
                }
                String description = cellText(row, columns, "item_description", formatter, evaluator);
                if (description.isBlank()) throw excelError(rowNumber, "item_description is required.");
                BigDecimal quantity = excelNumber(row, columns, "quantity", formatter, evaluator, rowNumber, true)
                        .setScale(3, RoundingMode.HALF_UP);
                BigDecimal unitPrice = excelNumber(row, columns, "unit_price", formatter, evaluator, rowNumber, true)
                        .setScale(2, RoundingMode.HALF_UP);
                if (quantity.signum() <= 0) throw excelError(rowNumber, "quantity must be greater than zero.");
                if (unitPrice.signum() < 0) throw excelError(rowNumber, "unit_price cannot be negative.");
                BigDecimal discount = optionalMoney(row, columns, "discount", formatter, evaluator, rowNumber);
                BigDecimal vat = optionalMoney(row, columns, "vat", formatter, evaluator, rowNumber);
                BigDecimal additionalCharges = optionalMoney(row, columns, "additional_charges", formatter, evaluator, rowNumber);
                if (discount.signum() < 0 || vat.signum() < 0 || additionalCharges.signum() < 0) {
                    throw excelError(rowNumber, "discount, vat and additional_charges cannot be negative.");
                }

                ExcelReceipt candidate = new ExcelReceipt(receiptNo, date, type, supplierName, tin,
                        cellText(row, columns, "supplier_address", formatter, evaluator),
                        cellText(row, columns, "supplier_contact", formatter, evaluator),
                        projectName, projectCode, fundSource, discount, vat, additionalCharges,
                        new ArrayList<>(List.of(new ReceiptItem(description, quantity, unitPrice))), rowNumber);
                String key = normalize(tin) + "|" + normalize(receiptNo);
                ExcelReceipt existing = grouped.get(key);
                if (existing == null) {
                    grouped.put(key, candidate);
                } else {
                    if (!existing.sameHeader(candidate)) {
                        throw excelError(rowNumber, "receipt-level fields must match across rows for the same receipt.");
                    }
                    existing.items().add(candidate.items().get(0));
                }
            }
            if (grouped.isEmpty()) throw new RepositoryException("The workbook contains no receipt data rows.", false);
            for (ExcelReceipt receipt : grouped.values()) {
                BigDecimal subtotal = receipt.items().stream()
                        .map(ReceiptItem::subtotal).reduce(BigDecimal.ZERO, BigDecimal::add);
                if (receipt.discount().compareTo(ReceiptMath.money(subtotal)) > 0) {
                    throw excelError(receipt.firstRowNumber(), "discount cannot be more than the subtotal for receipt "
                            + receipt.receiptNo() + ".");
                }
            }
            return List.copyOf(grouped.values());
        } catch (RepositoryException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            throw new RepositoryException("Could not read the Excel workbook: " + e.getMessage(), false);
        }
    }

    private static BigDecimal optionalMoney(Row row, Map<String, Integer> columns, String column,
                                            DataFormatter formatter, FormulaEvaluator evaluator,
                                            int rowNumber) {
        BigDecimal value = excelNumber(row, columns, column, formatter, evaluator, rowNumber, false);
        if (value.signum() < 0) throw excelError(rowNumber, column + " cannot be negative.");
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private static BigDecimal excelNumber(Row row, Map<String, Integer> columns, String column,
                                          DataFormatter formatter, FormulaEvaluator evaluator,
                                          int rowNumber, boolean required) {
        String value = cellText(row, columns, column, formatter, evaluator);
        if (value.isBlank()) {
            if (required) throw excelError(rowNumber, column + " is required.");
            return BigDecimal.ZERO;
        }
        try {
            return new BigDecimal(value.replace(",", "").replace("₱", "").trim());
        } catch (NumberFormatException e) {
            throw excelError(rowNumber, column + " must be a number.");
        }
    }

    private static LocalDate excelDate(Row row, Integer column, DataFormatter formatter,
                                       FormulaEvaluator evaluator, int rowNumber) {
        Cell cell = column == null ? null : row.getCell(column, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
        if (cell == null) throw excelError(rowNumber, "date is required.");
        if (cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            try {
                return DateUtil.getLocalDateTime(cell.getNumericCellValue()).toLocalDate();
            } catch (RuntimeException e) {
                throw excelError(rowNumber, "date is invalid.");
            }
        }
        String value = formatter.formatCellValue(cell, evaluator).trim();
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException ignored) {
            try {
                return LocalDate.parse(value, DateTimeFormatter.ofPattern("M/d/uuuu", Locale.ROOT));
            } catch (DateTimeParseException e) {
                throw excelError(rowNumber, "date must be an Excel date or yyyy-MM-dd.");
            }
        }
    }

    private static ReceiptType excelType(String value, int rowNumber) {
        if (value.isBlank()) return ReceiptType.OFFICIAL_RECEIPT;
        String normalized = normalizeHeader(value);
        for (ReceiptType type : ReceiptType.values()) {
            if (normalizeHeader(type.name()).equals(normalized)
                    || normalizeHeader(type.label()).equals(normalized)) return type;
        }
        throw excelError(rowNumber, "type is not a supported receipt type.");
    }

    private static String cellText(Row row, Map<String, Integer> columns, String name,
                                   DataFormatter formatter, FormulaEvaluator evaluator) {
        Integer column = columns.get(normalizeHeader(name));
        if (column == null) return "";
        Cell cell = row.getCell(column, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
        return cell == null ? "" : formatter.formatCellValue(cell, evaluator).trim();
    }

    private static boolean isBlank(Row row, DataFormatter formatter,
                                   FormulaEvaluator evaluator) {
        if (row == null) return true;
        for (Cell cell : row) if (!formatter.formatCellValue(cell, evaluator).isBlank()) return false;
        return true;
    }

    private static String normalizeHeader(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    private static String receiptKey(UUID supplierId, String receiptNo) {
        return supplierId + "|" + normalize(receiptNo);
    }

    private static RepositoryException excelError(int row, String message) {
        return new RepositoryException("Excel row " + row + ": " + message, false);
    }

    private record ExcelReceipt(String receiptNo, LocalDate date, ReceiptType type, String supplierName,
                                String supplierTin, String supplierAddress, String supplierContact,
                                String projectName, String projectCode, String fundSource,
                                BigDecimal discount, BigDecimal vat, BigDecimal additionalCharges,
                                List<ReceiptItem> items, int firstRowNumber) {
        private boolean sameHeader(ExcelReceipt other) {
            return receiptNo.equals(other.receiptNo) && date.equals(other.date) && type == other.type
                    && supplierName.equals(other.supplierName) && supplierTin.equals(other.supplierTin)
                    && supplierAddress.equals(other.supplierAddress) && supplierContact.equals(other.supplierContact)
                    && projectName.equals(other.projectName) && projectCode.equals(other.projectCode)
                    && fundSource.equals(other.fundSource) && discount.compareTo(other.discount) == 0
                    && vat.compareTo(other.vat) == 0 && additionalCharges.compareTo(other.additionalCharges) == 0;
        }
    }

    private record ExcelPlan(List<ExcelReceipt> receipts, Map<String, Supplier> suppliers,
                             Map<String, Project> projects, List<String> duplicates) { }

    private record DirectoryPlan(JsonNode root, Map<UUID, UUID> userIds,
                                 Map<String, byte[]> attachmentBytes) { }

    private record CloudRecords(Set<UUID> ids, Map<String, Set<UUID>> idsByKey) { }

    private record CloudReceiptRecords(Set<UUID> ids, Map<String, Set<UUID>> idsByKey) { }

    public Result importDirectory(Path dataDirectory) throws AttachmentException {
        DirectoryPreview preview = previewDirectory(dataDirectory);
        if (!preview.valid()) {
            ImportIssue issue = preview.issues().get(0);
            throw new RepositoryException(issue.context() + ": " + issue.message(), false);
        }
        return importDirectory(preview);
    }

    /**
     * Reads and validates the complete local import, including attachment backups, before any cloud writes.
     * Cloud identifiers and account mappings are captured for the confirmation summary.
     */
    public DirectoryPreview previewDirectory(Path dataDirectory) throws AttachmentException {
        Path directory = dataDirectory.toAbsolutePath().normalize();
        Path dataFile = directory.resolve("data.json");
        JsonNode root;
        try {
            if (!Files.isRegularFile(dataFile)) {
                return invalidDirectoryPreview("data.json", "No data.json was found in the selected folder.");
            }
            root = SupabaseHttp.JSON.readTree(Files.readAllBytes(dataFile));
        } catch (IOException e) {
            return invalidDirectoryPreview("data.json", "Could not read the local data file: " + e.getMessage());
        }
        if (root == null || !root.isObject() || root.path("version").asInt(-1) != 1) {
            return invalidDirectoryPreview("data.json", "The selected file is not a supported BRED data file.");
        }
        Set<UUID> localSupplierIds;
        Set<UUID> localProjectIds;
        try {
            requireArray(root, "users");
            requireArray(root, "suppliers");
            requireArray(root, "projects");
            requireArray(root, "receipts");
            requireArray(root, "activity");
            root = root.deepCopy();
            validateUniqueIds(root, "users");
            validateUniqueIds(root, "suppliers");
            validateUniqueIds(root, "projects");
            validateUniqueIds(root, "receipts");
            localSupplierIds = localIds(root.path("suppliers"));
            localProjectIds = localIds(root.path("projects"));
        } catch (RepositoryException e) {
            return invalidDirectoryPreview("data.json", e.getMessage());
        }

        Map<String, byte[]> attachmentBytes = new LinkedHashMap<>();
        Map<String, UUID> localSupplierTins = new LinkedHashMap<>();
        Map<String, UUID> localProjectCodes = new LinkedHashMap<>();
        int attachments = 0;
        try {
            for (String field : List.of("suppliers", "projects", "receipts", "activity")) {
                JsonNode rows = root.path(field);
                for (int i = 0; i < rows.size(); i++) {
                    JsonNode row = rows.get(i);
                    String context = "data.json → " + field + "[" + (i + 1) + "]";
                    if (!row.isObject()) throw new RepositoryException(context + ": expected an object.", false);
                    try {
                        switch (field) {
                            case "suppliers" -> {
                                UUID id = uuid(row, "id");
                                requireLocalText(row, "businessName", "businessName is required.");
                                requireLocalText(row, "tin", "tin is required.");
                                ensureUniqueLocalValue(localSupplierTins, normalize(text(row, "tin")), id,
                                        "another supplier has the same normalized TIN.");
                                new Supplier(id, text(row, "businessName"), text(row, "tin"),
                                        text(row, "address"), text(row, "contactNumber"),
                                        row.hasNonNull("taxClassification") ? text(row, "taxClassification") : "UNCLASSIFIED");
                            }
                            case "projects" -> {
                                UUID id = uuid(row, "id");
                                requireLocalText(row, "name", "name is required.");
                                requireLocalText(row, "code", "code is required.");
                                ensureUniqueLocalValue(localProjectCodes, normalize(text(row, "code")), id,
                                        "another project has the same normalized code.");
                                new Project(id, text(row, "name"), text(row, "code"), text(row, "fundSource"));
                            }
                            case "receipts" -> {
                                validateLocalReceipt(row);
                                UUID supplierId = uuid(row, "supplierId");
                                UUID projectId = nullableUuid(row.get("projectId"));
                                if (!localSupplierIds.contains(supplierId)) {
                                    throw new RepositoryException("supplierId does not match a supplier in data.json.", false);
                                }
                                if (projectId != null && !localProjectIds.contains(projectId)) {
                                    throw new RepositoryException("projectId does not match a project in data.json.", false);
                                }
                                JsonNode sourceAttachments = row.path("attachments");
                                if (!sourceAttachments.isMissingNode() && !sourceAttachments.isArray()) {
                                    throw new RepositoryException("attachments must be an array.", false);
                                }
                                LocalAttachmentStore localAttachments = new LocalAttachmentStore(directory);
                                UUID receiptId = uuid(row, "id");
                                for (int j = 0; j < sourceAttachments.size(); j++) {
                                    JsonNode node = sourceAttachments.get(j);
                                    Attachment source = new Attachment(text(node, "fileName"), text(node, "storagePath"));
                                    try {
                                        byte[] data = localAttachments.download(source);
                                        validateImportAttachment(receiptId, source, data);
                                        attachmentBytes.put(source.storagePath(), data);
                                    } catch (AttachmentException e) {
                                        throw new RepositoryException("attachment " + (j + 1) + " ("
                                                + source.fileName() + "): " + e.getMessage(), false);
                                    }
                                    attachments++;
                                }
                            }
                            case "activity" -> {
                                instant(row, "at");
                                nullableUuid(row.get("userId"));
                                requireLocalString(row, "userName", false);
                                requireLocalString(row, "action", true);
                                requireLocalString(row, "detail", false);
                            }
                            default -> throw new IllegalStateException("Unexpected local data section.");
                        }
                    } catch (RuntimeException e) {
                        throw new RepositoryException(context + ": " + e.getMessage(), false);
                    }
                }
            }
        } catch (RepositoryException e) {
            return invalidDirectoryPreview("data.json", e.getMessage());
        }

        Map<UUID, UUID> userIds = loadCloudUserIds(root.path("users"));
        CloudRecords existingSuppliers = cloudRecords("suppliers", "tin");
        CloudRecords existingProjects = cloudRecords("projects", "code");
        CloudReceiptRecords existingReceipts = cloudReceiptRecords();
        int supplierCreates = countNewIds(root.path("suppliers"), existingSuppliers.ids());
        int projectCreates = countNewIds(root.path("projects"), existingProjects.ids());
        int receiptCreates = countNewIds(root.path("receipts"), existingReceipts.ids());
        List<ImportIssue> validationIssues = new ArrayList<>();
        addCloudNaturalKeyIssues(root.path("suppliers"), "tin", "supplier TIN",
                existingSuppliers, validationIssues);
        addCloudNaturalKeyIssues(root.path("projects"), "code", "project code",
                existingProjects, validationIssues);
        List<ImportIssue> conflicts = findReceiptConflicts(root.path("receipts"), existingReceipts);
        DirectoryPlan plan = new DirectoryPlan(root, Map.copyOf(userIds), Map.copyOf(attachmentBytes));
        return new DirectoryPreview(plan, validationIssues, conflicts, supplierCreates,
                root.path("suppliers").size() - supplierCreates, projectCreates,
                root.path("projects").size() - projectCreates, receiptCreates,
                root.path("receipts").size() - receiptCreates, attachments,
                root.path("activity").size(), root.path("users").size());
    }

    /** Imports exactly the validated snapshot and attachment bytes shown by the preview. */
    public Result importDirectory(DirectoryPreview preview) throws AttachmentException {
        if (preview == null || !preview.valid()) {
            throw new RepositoryException("Preview a valid local data folder before importing it.", false);
        }
        JsonNode root = preview.plan.root();
        int supplierCount = importSuppliers(root.path("suppliers"));
        int projectCount = importProjects(root.path("projects"));
        int[] receiptCounts = importReceipts(root.path("receipts"), preview.plan.attachmentBytes());
        int activityCount = importActivity(root.path("activity"), preview.plan.userIds());
        return new Result(supplierCount, projectCount, receiptCounts[0], receiptCounts[1],
                activityCount, root.path("users").size());
    }

    private static DirectoryPreview invalidDirectoryPreview(String context, String message) {
        return new DirectoryPreview(null, List.of(new ImportIssue(context, message)), List.of(),
                0, 0, 0, 0, 0, 0, 0, 0, 0);
    }

    private CloudRecords cloudRecords(String table, String keyColumn) {
        try {
            Set<UUID> ids = new LinkedHashSet<>();
            Map<String, Set<UUID>> idsByKey = new LinkedHashMap<>();
            for (JsonNode row : rest.selectAll(table, "select=id," + keyColumn)) {
                UUID id = UUID.fromString(row.path("id").asText());
                ids.add(id);
                String key = normalize(row.path(keyColumn).asText());
                if (!key.isBlank()) idsByKey.computeIfAbsent(key, ignored -> new LinkedHashSet<>()).add(id);
            }
            return new CloudRecords(ids, idsByKey);
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private CloudReceiptRecords cloudReceiptRecords() {
        try {
            Set<UUID> ids = new LinkedHashSet<>();
            Map<String, Set<UUID>> idsByKey = new LinkedHashMap<>();
            for (JsonNode row : rest.selectAll("receipts", "select=id,supplier_id,receipt_no")) {
                UUID id = UUID.fromString(row.path("id").asText());
                UUID supplierId = UUID.fromString(row.path("supplier_id").asText());
                String key = receiptKey(supplierId, row.path("receipt_no").asText());
                ids.add(id);
                idsByKey.computeIfAbsent(key, ignored -> new LinkedHashSet<>()).add(id);
            }
            return new CloudReceiptRecords(ids, idsByKey);
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private static void addCloudNaturalKeyIssues(JsonNode rows, String keyField, String label,
                                                 CloudRecords existing, List<ImportIssue> issues) {
        for (int i = 0; i < rows.size(); i++) {
            JsonNode row = rows.get(i);
            String key = normalize(text(row, keyField));
            UUID id = uuid(row, "id");
            Set<UUID> matchingIds = existing.idsByKey().getOrDefault(key, Set.of());
            for (UUID matchingId : matchingIds) {
                if (!matchingId.equals(id)) {
                    issues.add(new ImportIssue("data.json → " + (keyField.equals("tin") ? "suppliers" : "projects")
                            + "[" + (i + 1) + "]", label + " is already assigned to a different Cloud record."));
                    break;
                }
            }
        }
    }

    private static List<ImportIssue> findReceiptConflicts(JsonNode rows, CloudReceiptRecords existing) {
        List<ImportIssue> conflicts = new ArrayList<>();
        Map<String, Integer> firstRowByKey = new LinkedHashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            JsonNode row = rows.get(i);
            String key = receiptKey(uuid(row, "supplierId"), text(row, "receiptNo"));
            UUID id = uuid(row, "id");
            String context = "data.json → receipts[" + (i + 1) + "]";
            Integer firstRow = firstRowByKey.putIfAbsent(key, i + 1);
            if (firstRow != null) {
                conflicts.add(new ImportIssue(context, "This receipt number duplicates the normalized receipt key "
                        + "in data.json → receipts[" + firstRow + "]."));
            }
            for (UUID existingId : existing.idsByKey().getOrDefault(key, Set.of())) {
                if (!existingId.equals(id)) {
                    conflicts.add(new ImportIssue(context, "receipt_no \"" + text(row, "receiptNo")
                            + "\" for supplier " + text(row, "supplierId") + " belongs to a different "
                            + "Cloud receipt ID (" + existingId + ")."));
                }
            }
        }
        return List.copyOf(conflicts);
    }

    private static int countNewIds(JsonNode rows, Set<UUID> existing) {
        int count = 0;
        for (JsonNode row : rows) if (!existing.contains(uuid(row, "id"))) count++;
        return count;
    }

    private static void validateUniqueIds(JsonNode root, String field) {
        Set<UUID> seen = new LinkedHashSet<>();
        JsonNode rows = root.path(field);
        for (int i = 0; i < rows.size(); i++) {
            JsonNode row = rows.get(i);
            String context = "data.json → " + field + "[" + (i + 1) + "]";
            if (!row.isObject()) throw new RepositoryException(context + ": expected an object.", false);
            UUID id;
            try {
                id = uuid(row, "id");
            } catch (RepositoryException e) {
                throw new RepositoryException(context + ": " + e.getMessage(), false);
            }
            if (!seen.add(id)) throw new RepositoryException(context + ": duplicate record ID.", false);
        }
    }

    private static Set<UUID> localIds(JsonNode rows) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (JsonNode row : rows) ids.add(uuid(row, "id"));
        return ids;
    }

    private static void requireLocalText(JsonNode row, String field, String message) {
        if (text(row, field).isBlank()) throw new RepositoryException(message, false);
    }

    private static void requireLocalString(JsonNode row, String field, boolean nonblank) {
        JsonNode value = row.get(field);
        if (value == null || !value.isTextual() || (nonblank && value.asText().isBlank())) {
            throw new RepositoryException(field + (nonblank ? " is required." : " must be a string."), false);
        }
    }

    private static void ensureUniqueLocalValue(Map<String, UUID> idsByValue, String value, UUID id,
                                               String message) {
        UUID prior = idsByValue.putIfAbsent(value, id);
        if (prior != null && !prior.equals(id)) throw new RepositoryException(message, false);
    }

    private static void validateLocalReceipt(JsonNode row) {
        uuid(row, "id");
        uuid(row, "supplierId");
        nullableUuid(row.get("projectId"));
        if (text(row, "receiptNo").isBlank()) throw new RepositoryException("receiptNo is required.", false);
        LocalDate.parse(text(row, "date"));
        ReceiptType.fromDb(text(row, "type"));
        List<ReceiptItem> items = new ArrayList<>();
        BigDecimal subtotal = BigDecimal.ZERO;
        JsonNode sourceItems = row.path("items");
        if (!sourceItems.isMissingNode() && !sourceItems.isArray()) {
            throw new RepositoryException("items must be an array.", false);
        }
        if (sourceItems.isMissingNode() || sourceItems.isEmpty()) {
            throw new RepositoryException("A receipt must contain at least one item.", false);
        }
        for (JsonNode item : sourceItems) {
            if (text(item, "description").isBlank()) {
                throw new RepositoryException("Receipt item description is required.", false);
            }
            BigDecimal quantity = new BigDecimal(text(item, "quantity"));
            BigDecimal unitPrice = new BigDecimal(text(item, "unitPrice"));
            if (quantity.signum() <= 0) throw new RepositoryException("Receipt item quantity must be greater than zero.", false);
            if (unitPrice.signum() < 0) throw new RepositoryException("Receipt item unit price cannot be negative.", false);
            requireNumericPrecision(quantity, 14, 3, "Receipt item quantity");
            requireNumericPrecision(unitPrice, 14, 2, "Receipt item unit price");
            ReceiptItem parsed = new ReceiptItem(text(item, "description"), quantity,
                    item.hasNonNull("unit") ? text(item, "unit") : "pc", unitPrice);
            items.add(parsed);
            subtotal = subtotal.add(parsed.subtotal());
        }
        JsonNode sourceAttachments = row.path("attachments");
        if (!sourceAttachments.isMissingNode() && !sourceAttachments.isArray()) {
            throw new RepositoryException("attachments must be an array.", false);
        }
        BigDecimal discount = decimal(row, "discount");
        BigDecimal vat = decimal(row, "vat");
        BigDecimal charges = decimal(row, "additionalCharges");
        BigDecimal ewtRate = decimal(row, "ewtRate");
        for (Map.Entry<String, BigDecimal> amount : Map.of("discount", discount, "vat", vat,
                "additionalCharges", charges).entrySet()) {
            if (amount.getValue().signum() < 0) {
                throw new RepositoryException(amount.getKey() + " cannot be negative.", false);
            }
            requireNumericPrecision(amount.getValue(), 14, 2, amount.getKey());
        }
        if (discount.compareTo(ReceiptMath.money(subtotal)) > 0) {
            throw new RepositoryException("Discount cannot be more than the subtotal.", false);
        }
        if (ewtRate.signum() < 0 || ewtRate.compareTo(new BigDecimal("100")) > 0) {
            throw new RepositoryException("ewtRate must be between zero and 100.", false);
        }
        requireNumericPrecision(ewtRate, 5, 2, "ewtRate");
        String paymentMethod = row.hasNonNull("paymentMethod") ? text(row, "paymentMethod") : "Cash";
        if (!Set.of("Cash", "Card", "E-wallet").contains(paymentMethod)) {
            throw new RepositoryException("paymentMethod must be Cash, Card, or E-wallet.", false);
        }
        instant(row, "createdAt");
        instant(row, "modifiedAt");
    }

    private static void requireNumericPrecision(BigDecimal value, int precision, int scale, String label) {
        if (value.setScale(scale, java.math.RoundingMode.HALF_UP).precision() > precision) {
            throw new RepositoryException(label + " is outside the supported numeric range.", false);
        }
    }

    private static void validateImportAttachment(UUID receiptId, Attachment source, byte[] data)
            throws AttachmentException {
        String path = source.storagePath();
        if (AttachmentRules.contentType(source.fileName()) == null || data.length > AttachmentRules.MAX_BYTES
                || !path.startsWith(receiptId + "/") || !path.matches("[A-Za-z0-9._/-]+")
                || path.contains("../") || path.endsWith("/..")) {
            throw new AttachmentException("That local attachment cannot be imported.");
        }
    }

    private Map<UUID, UUID> loadCloudUserIds(JsonNode localUsers) {
        try {
            Map<String, UUID> byEmail = new LinkedHashMap<>();
            for (JsonNode profile : rest.selectAll("profiles", "select=id,email")) {
                byEmail.put(profile.path("email").asText().trim().toLowerCase(Locale.ROOT),
                        UUID.fromString(profile.path("id").asText()));
            }
            Map<UUID, UUID> mapped = new LinkedHashMap<>();
            for (JsonNode user : localUsers) {
                UUID cloudId = byEmail.get(text(user, "email").trim().toLowerCase(Locale.ROOT));
                if (cloudId != null) mapped.put(uuid(user, "id"), cloudId);
            }
            return mapped;
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private int importSuppliers(JsonNode rows) {
        for (JsonNode row : rows) {
            Map<String, Object> values = new LinkedHashMap<>();
            values.put("id", uuid(row, "id").toString());
            values.put("business_name", text(row, "businessName"));
            values.put("tin", text(row, "tin"));
            values.put("address", text(row, "address"));
            values.put("contact_number", text(row, "contactNumber"));
            upsert("suppliers", values);
        }
        return rows.size();
    }

    private int importProjects(JsonNode rows) {
        for (JsonNode row : rows) {
            Map<String, Object> values = new LinkedHashMap<>();
            values.put("id", uuid(row, "id").toString());
            values.put("name", text(row, "name"));
            values.put("code", text(row, "code"));
            values.put("fund_source", text(row, "fundSource"));
            upsert("projects", values);
        }
        return rows.size();
    }

    private int[] importReceipts(JsonNode rows, Map<String, byte[]> attachmentBytes) throws AttachmentException {
        int attachmentCount = 0;
        for (JsonNode row : rows) {
            UUID receiptId = uuid(row, "id");
            List<Attachment> attachments = new ArrayList<>();
            for (JsonNode node : row.path("attachments")) {
                Attachment source = new Attachment(text(node, "fileName"), text(node, "storagePath"));
                byte[] data = attachmentBytes.get(source.storagePath());
                if (data == null) {
                    throw new AttachmentException("An attachment was not present in the confirmed import preview.");
                }
                attachments.add(cloudAttachments.importCopy(receiptId, source, data));
                attachmentCount++;
            }

            List<ReceiptItem> items = new ArrayList<>();
            for (JsonNode node : row.path("items")) {
                items.add(new ReceiptItem(text(node, "description"),
                        new BigDecimal(text(node, "quantity")),
                        node.hasNonNull("unit") ? text(node, "unit") : "pc",
                        new BigDecimal(text(node, "unitPrice"))));
            }
            UUID projectId = nullableUuid(row.get("projectId"));
            Receipt receipt = new Receipt(receiptId, text(row, "receiptNo"),
                    LocalDate.parse(text(row, "date")), ReceiptType.fromDb(text(row, "type")),
                    uuid(row, "supplierId"), projectId, items,
                    decimal(row, "discount"), decimal(row, "vat"), decimal(row, "additionalCharges"),
                    attachments, null, instant(row, "createdAt"), instant(row, "modifiedAt"), null,
                    text(row, "notes"), row.hasNonNull("paymentMethod") ? text(row, "paymentMethod") : "Cash",
                    decimal(row, "ewtRate"),
                    row.hasNonNull("classification") ? text(row, "classification") : "Unclassified");
            receipts.save(receipt);
        }
        return new int[] {rows.size(), attachmentCount};
    }

    private int importActivity(JsonNode rows, Map<UUID, UUID> cloudUserIds) {
        if (rows.isEmpty()) return 0;

        int imported = 0;
        List<Map<String, Object>> batch = new ArrayList<>(ACTIVITY_BATCH_SIZE);
        int index = 0;
        for (JsonNode row : rows) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("source_key", activityKey(index++, row));
            entry.put("at", instant(row, "at").toString());
            UUID localUserId = nullableUuid(row.get("userId"));
            UUID cloudUserId = localUserId == null ? null : cloudUserIds.get(localUserId);
            entry.put("user_id", cloudUserId == null ? null : cloudUserId.toString());
            entry.put("user_name", text(row, "userName"));
            entry.put("action", text(row, "action"));
            entry.put("detail", text(row, "detail"));
            batch.add(entry);
            if (batch.size() == ACTIVITY_BATCH_SIZE) {
                invokeActivityImport(batch);
                imported += batch.size();
                batch.clear();
            }
        }
        if (!batch.isEmpty()) {
            invokeActivityImport(batch);
            imported += batch.size();
        }
        return imported;
    }

    private void invokeActivityImport(List<Map<String, Object>> entries) {
        try {
            rest.invokeFunction("admin-import-activity", Map.of("entries", entries));
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private void upsert(String table, Map<String, Object> values) {
        try {
            rest.upsert(table, "id", values);
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private static void requireArray(JsonNode root, String field) {
        if (!root.path(field).isArray()) {
            throw new RepositoryException("The local data file is missing its " + field + " records.", false);
        }
    }

    private static UUID uuid(JsonNode node, String field) {
        try {
            return UUID.fromString(text(node, field));
        } catch (IllegalArgumentException e) {
            throw new RepositoryException("A local record has an invalid " + field + ".", false);
        }
    }

    private static UUID nullableUuid(JsonNode node) {
        if (node == null || node.isNull() || node.asText().isBlank()) return null;
        try {
            return UUID.fromString(node.asText());
        } catch (IllegalArgumentException e) {
            throw new RepositoryException("A local record has an invalid UUID.", false);
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) return "";
        return value.asText();
    }

    private static BigDecimal decimal(JsonNode node, String field) {
        String value = text(node, field);
        return value.isBlank() ? BigDecimal.ZERO : new BigDecimal(value);
    }

    private static Instant instant(JsonNode node, String field) {
        try {
            return Instant.parse(text(node, field));
        } catch (RuntimeException e) {
            throw new RepositoryException("A local record has an invalid " + field + " timestamp.", false);
        }
    }

    private static String activityKey(int index, JsonNode row) {
        String canonical = index + "|" + text(row, "at") + "|" + text(row, "userId") + "|"
                + text(row, "userName") + "|" + text(row, "action") + "|" + text(row, "detail");
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8));
            return "local-import:" + HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available.", e);
        }
    }
}
