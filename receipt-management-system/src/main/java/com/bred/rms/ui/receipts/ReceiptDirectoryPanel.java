package com.bred.rms.ui.receipts;

import com.bred.rms.config.AppContext;
import com.bred.rms.models.Project;
import com.bred.rms.models.Receipt;
import com.bred.rms.models.ReceiptMath;
import com.bred.rms.models.Supplier;
import com.bred.rms.models.User;
import com.bred.rms.repositories.ReceiptPage;
import com.bred.rms.services.ReceiptQuery;
import com.bred.rms.ui.RefreshablePanel;
import com.bred.rms.ui.components.DateField;
import com.bred.rms.ui.components.StyledScrollPane;
import com.bred.rms.ui.components.ModernTable;
import com.bred.rms.ui.theme.RmsColors;
import com.bred.rms.ui.theme.ThemeManager;
import com.bred.rms.utils.BackgroundTask;

import javax.swing.BorderFactory;
import javax.swing.DefaultComboBoxModel;
import javax.swing.JButton;
import javax.swing.JComboBox;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTable;
import javax.swing.JTextField;
import javax.swing.SortOrder;
import javax.swing.Timer;
import javax.swing.event.DocumentEvent;
import javax.swing.event.DocumentListener;
import javax.swing.table.DefaultTableCellRenderer;
import javax.swing.table.TableRowSorter;
import java.awt.BorderLayout;
import java.awt.Cursor;
import java.awt.FlowLayout;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

/** The searchable receipt directory. Clicking a receipt number opens its detail view. */
public final class ReceiptDirectoryPanel extends JPanel implements RefreshablePanel {
    private static final int PAGE_SIZE = 50;

    private record Choice(UUID id, String label) {
        @Override public String toString() { return label; }
    }

    private record Loaded(ReceiptPage page, List<Supplier> suppliers, List<Project> projects,
                          Map<java.util.UUID, String> companies) { }

    private final AppContext ctx;
    private final Consumer<UUID> onOpen;
    private final JTextField search = new JTextField(22);
    private final DateField from = new DateField();
    private final DateField to = new DateField();
    private final JComboBox<Choice> supplierBox = new JComboBox<>();
    private final JComboBox<Choice> projectBox = new JComboBox<>();
    private final JTable table = new JTable();
    private final JLabel status = new JLabel(" ");
    private final JLabel pageStatus = new JLabel("Page 1 of 1");
    private final JButton previousPage = new JButton("Previous");
    private final JButton nextPage = new JButton("Next");
    private final JButton add = new JButton("+ Add Receipt");
    private final Consumer<Boolean> themeListener = dark -> styleAddButton();
    private final Timer debounce;
    private final JButton importDocuments = new JButton("Import Documents");
    private int requestId;
    private boolean updatingCombos;
    private int pageOffset;
    private long totalCount;
    private boolean loading;
    private List<Supplier> supplierCache;
    private List<Project> projectCache;

    public ReceiptDirectoryPanel(AppContext ctx, Consumer<UUID> onOpen, Runnable onAdd) {
        this(ctx, onOpen, onAdd, null);
    }

    public ReceiptDirectoryPanel(AppContext ctx, Consumer<UUID> onOpen, Runnable onAdd, Runnable onImport) {
        super(new BorderLayout(0, 12));
        this.ctx = ctx;
        this.onOpen = onOpen;
        setOpaque(false);

        search.putClientProperty("JTextField.placeholderText", "Search receipt no., TIN, supplier, item or project");
        supplierBox.addItem(new Choice(null, "All suppliers"));
        projectBox.addItem(new Choice(null, "All projects"));
        styleAddButton();
        add.addActionListener(e -> {
            invalidateLookups();
            onAdd.run();
        });
        User user = ctx.currentUser.get();
        if (onImport != null && user != null && user.role() == com.bred.rms.models.Role.ADMIN
                && user.active() && user.companyId() != null) {
            importDocuments.addActionListener(e -> {
                invalidateLookups();
                onImport.run();
            });
        } else {
            importDocuments.setVisible(false);
        }
        JButton refresh = new JButton("Refresh");
        refresh.setToolTipText("Load the latest receipts from the shared database");
        refresh.addActionListener(e -> {
            invalidateLookups();
            pageOffset = 0;
            loadPage();
        });
        JButton clear = new JButton("Clear filters");
        clear.addActionListener(e -> {
            pageOffset = 0;
            search.setText("");
            from.setText("");
            to.setText("");
            supplierBox.setSelectedIndex(0);
            projectBox.setSelectedIndex(0);
            loadPage();
        });
        previousPage.addActionListener(e -> {
            if (pageOffset >= PAGE_SIZE) {
                pageOffset -= PAGE_SIZE;
                loadPage();
            }
        });
        nextPage.addActionListener(e -> {
            if (pageOffset + PAGE_SIZE < totalCount) {
                pageOffset += PAGE_SIZE;
                loadPage();
            }
        });

        JPanel top = new JPanel(new BorderLayout(0, 8));
        top.setOpaque(false);
        JPanel row1 = new JPanel(new BorderLayout(10, 0));
        row1.setOpaque(false);
        row1.add(search, BorderLayout.CENTER);
        JPanel actions = new JPanel(new FlowLayout(FlowLayout.RIGHT, 8, 0));
        actions.setOpaque(false);
        actions.add(refresh);
        if (importDocuments.isVisible()) actions.add(importDocuments);
        actions.add(add);
        row1.add(actions, BorderLayout.EAST);
        JPanel row2 = new JPanel(new FlowLayout(FlowLayout.LEFT, 8, 0));
        row2.setOpaque(false);
        row2.add(new JLabel("From"));
        row2.add(from);
        row2.add(new JLabel("To"));
        row2.add(to);
        row2.add(supplierBox);
        row2.add(projectBox);
        row2.add(clear);
        top.add(row1, BorderLayout.NORTH);
        top.add(row2, BorderLayout.CENTER);
        add(top, BorderLayout.NORTH);

        ModernTable.apply(table);
        table.setAutoCreateRowSorter(false);
        table.getTableHeader().setReorderingAllowed(false);
        add(new StyledScrollPane(table), BorderLayout.CENTER);
        status.setForeground(RmsColors.SECONDARY_TEXT);
        status.setBorder(BorderFactory.createEmptyBorder(2, 2, 0, 2));
        JPanel footer = new JPanel(new BorderLayout(8, 0));
        footer.setOpaque(false);
        footer.add(status, BorderLayout.CENTER);
        JPanel navigation = new JPanel(new FlowLayout(FlowLayout.RIGHT, 8, 0));
        navigation.setOpaque(false);
        navigation.add(previousPage);
        navigation.add(pageStatus);
        navigation.add(nextPage);
        footer.add(navigation, BorderLayout.EAST);
        add(footer, BorderLayout.SOUTH);
        installTableBehaviour();
        setModel(new ReceiptTableModel(List.of(), Map.of(), Map.of()));

        debounce = new Timer(250, e -> loadPage());
        debounce.setRepeats(false);
        DocumentListener changed = new DocumentListener() {
            @Override public void insertUpdate(DocumentEvent e) { filterChanged(); }
            @Override public void removeUpdate(DocumentEvent e) { filterChanged(); }
            @Override public void changedUpdate(DocumentEvent e) { filterChanged(); }
        };
        search.getDocument().addDocumentListener(changed);
        from.getDocument().addDocumentListener(changed);
        to.getDocument().addDocumentListener(changed);
        supplierBox.addActionListener(e -> { if (!updatingCombos) resetFiltersAndRefresh(); });
        projectBox.addActionListener(e -> { if (!updatingCombos) resetFiltersAndRefresh(); });
        loadPage();
    }

    @Override
    public void addNotify() {
        super.addNotify();
        ThemeManager.addThemeListener(themeListener);
    }

    @Override
    public void removeNotify() {
        ThemeManager.removeThemeListener(themeListener);
        super.removeNotify();
    }

    private void styleAddButton() {
        add.setBackground(RmsColors.primaryAccent());
        add.setForeground(RmsColors.primaryForeground());
    }

    private void installTableBehaviour() {
        DefaultTableCellRenderer link = new DefaultTableCellRenderer() {
            @Override public java.awt.Component getTableCellRendererComponent(JTable t, Object v, boolean sel, boolean focus, int r, int c) {
                super.getTableCellRendererComponent(t, "<html><u>" + v + "</u></html>", sel, focus, r, c);
                if (!sel) setForeground(RmsColors.primary());
                return this;
            }
        };
        table.setDefaultRenderer(Object.class, new DefaultTableCellRenderer());
        table.addMouseListener(new MouseAdapter() {
            @Override public void mouseClicked(MouseEvent e) {
                int viewRow = table.rowAtPoint(e.getPoint());
                if (viewRow < 0) return;
                boolean onNumber = table.columnAtPoint(e.getPoint()) == 0;
                if (onNumber || e.getClickCount() == 2) open(viewRow);
            }
        });
        table.addMouseMotionListener(new MouseAdapter() {
            @Override public void mouseMoved(MouseEvent e) {
                boolean hand = table.rowAtPoint(e.getPoint()) >= 0 && table.columnAtPoint(e.getPoint()) == 0;
                table.setCursor(Cursor.getPredefinedCursor(hand ? Cursor.HAND_CURSOR : Cursor.DEFAULT_CURSOR));
            }
        });
        table.putClientProperty("rms.linkRenderer", link);
    }

    private void open(int viewRow) {
        ReceiptTableModel m = (ReceiptTableModel) table.getModel();
        onOpen.accept(m.receiptAt(table.convertRowIndexToModel(viewRow)).id());
    }

    private void setModel(ReceiptTableModel model) {
        table.setModel(model);
        TableRowSorter<ReceiptTableModel> sorter = new TableRowSorter<>(model);
        sorter.setComparator(1, (a, b) -> ReceiptTableModel.parseDate((String) a).compareTo(ReceiptTableModel.parseDate((String) b)));
        sorter.setComparator(5, (a, b) -> ReceiptTableModel.parseMoney((String) a).compareTo(ReceiptTableModel.parseMoney((String) b)));
        sorter.setComparator(6, (a, b) -> Integer.compare(count((String) a), count((String) b)));
        table.setRowSorter(sorter);
        sorter.setSortKeys(List.of(new javax.swing.RowSorter.SortKey(1, SortOrder.DESCENDING)));
        DefaultTableCellRenderer link = (DefaultTableCellRenderer) table.getClientProperty("rms.linkRenderer");
        table.getColumnModel().getColumn(0).setCellRenderer(link);
        int[] widths = {130, 110, 220, 180, 180, 120, 60};
        for (int i = 0; i < widths.length; i++) table.getColumnModel().getColumn(i).setPreferredWidth(widths[i]);
    }

    private static int count(String s) { return ReceiptTableModel.DASH.equals(s) ? 0 : Integer.parseInt(s); }

    private void resetFiltersAndRefresh() {
        pageOffset = 0;
        loadPage();
    }

    private void filterChanged() {
        pageOffset = 0;
        debounce.restart();
    }

    private void invalidateLookups() {
        supplierCache = null;
        projectCache = null;
    }

    /** Reloads receipts using the current search and filters. */
    @Override public void refreshData() {
        invalidateLookups();
        loadPage();
    }

    private void loadPage() {
        int id = ++requestId;
        if (!from.isValidInput() || !to.isValidInput()) {
            loading = false;
            updateNavigation();
            showMessage("Enter dates as YYYY-MM-DD.", true);
            return;
        }
        ReceiptQuery q = new ReceiptQuery(search.getText(), from.value(), to.value(),
                ((Choice) supplierBox.getSelectedItem()).id(), ((Choice) projectBox.getSelectedItem()).id());
        int requestedOffset = pageOffset;
        List<Supplier> knownSuppliers = supplierCache;
        List<Project> knownProjects = projectCache;
        loading = true;
        updateNavigation();
        showMessage("Loading…", false);
        BackgroundTask.run(() -> {
            ReceiptPage page = ctx.receipts.searchPage(q, requestedOffset, PAGE_SIZE);
            Map<java.util.UUID, String> companies = new HashMap<>();
            if (ctx.userRepository != null) {
                for (Receipt receipt : page.receipts()) {
                    java.util.UUID encoderId = receipt.encodedBy();
                    if (encoderId == null || companies.containsKey(encoderId)) continue;
                    ctx.userRepository.findById(encoderId).ifPresent(user ->
                            companies.put(encoderId, user.companyName().isBlank() ? "No company" : user.companyName()));
                }
            }
            List<Supplier> suppliers = knownSuppliers == null ? ctx.suppliers.findAll() : knownSuppliers;
            List<Project> projects = knownProjects == null ? ctx.projects.findAll() : knownProjects;
            return new Loaded(page, suppliers, projects, companies);
        }, loaded -> {
            if (id != requestId) return;
            if (requestedOffset > 0 && requestedOffset >= loaded.page().totalCount()) {
                pageOffset = (int) (((loaded.page().totalCount() - 1) / PAGE_SIZE) * PAGE_SIZE);
                loadPage();
                return;
            }
            loading = false;
            supplierCache = loaded.suppliers();
            projectCache = loaded.projects();
            show(loaded);
        }, error -> {
            if (id != requestId) return;
            loading = false;
            updateNavigation();
            showMessage(error instanceof RuntimeException && error.getMessage() != null
                    ? error.getMessage() : "Couldn't load receipts. Please try again.", true);
        });
    }

    private void show(Loaded loaded) {
        Map<UUID, Supplier> sup = new HashMap<>();
        loaded.suppliers().forEach(s -> sup.put(s.id(), s));
        Map<UUID, Project> proj = new HashMap<>();
        loaded.projects().forEach(p -> proj.put(p.id(), p));
        fillCombo(supplierBox, "All suppliers", loaded.suppliers().stream().map(s -> new Choice(s.id(), s.businessName())).toList());
        fillCombo(projectBox, "All projects", loaded.projects().stream().map(p -> new Choice(p.id(), p.name())).toList());
        setModel(new ReceiptTableModel(loaded.page().receipts(), sup, proj, loaded.companies()));
        totalCount = loaded.page().totalCount();
        BigDecimal pageTotal = loaded.page().receipts().stream()
                .map(Receipt::grandTotal).reduce(BigDecimal.ZERO, BigDecimal::add);
        long first = totalCount == 0 ? 0 : pageOffset + 1L;
        long last = Math.min((long) pageOffset + loaded.page().receipts().size(), totalCount);
        if (totalCount == 0) showMessage("No receipts match your search.", false);
        else showMessage("Showing " + first + "–" + last + " of " + totalCount + " receipts · Page total "
                + ReceiptMath.format(pageTotal), false);
        updateNavigation();
    }

    private void fillCombo(JComboBox<Choice> box, String allLabel, List<Choice> choices) {
        UUID selected = ((Choice) box.getSelectedItem()).id();
        updatingCombos = true;
        DefaultComboBoxModel<Choice> model = new DefaultComboBoxModel<>();
        model.addElement(new Choice(null, allLabel));
        choices.forEach(model::addElement);
        box.setModel(model);
        for (int i = 0; i < model.getSize(); i++) if (java.util.Objects.equals(model.getElementAt(i).id(), selected)) box.setSelectedIndex(i);
        updatingCombos = false;
    }

    private void showMessage(String text, boolean error) {
        status.setText(text);
        status.setForeground(error ? RmsColors.DANGER : RmsColors.SECONDARY_TEXT);
    }

    private void updateNavigation() {
        previousPage.setEnabled(!loading && pageOffset > 0);
        nextPage.setEnabled(!loading && pageOffset + PAGE_SIZE < totalCount);
        long pages = Math.max(1, (totalCount + PAGE_SIZE - 1) / PAGE_SIZE);
        long current = Math.min(pages, pageOffset / PAGE_SIZE + 1L);
        pageStatus.setText("Page " + current + " of " + pages);
    }
}
