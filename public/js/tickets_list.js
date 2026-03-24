(() => {
  const initLiveSearch = () => {
    const searchInput = document.getElementById("q");
    const filterForm = document.getElementById("ticketsFilterForm");
    const focusFlagKey = "ticketsLiveSearchRefocus";

    if (!searchInput || !filterForm) return;

    if (window.sessionStorage.getItem(focusFlagKey) === "1") {
      window.sessionStorage.removeItem(focusFlagKey);
      searchInput.focus();

      const endOfText = searchInput.value.length;
      if (typeof searchInput.setSelectionRange === "function") {
        searchInput.setSelectionRange(endOfText, endOfText);
      }
    }

    let submitTimer = null;

    const submitWithDelay = () => {
      window.clearTimeout(submitTimer);
      submitTimer = window.setTimeout(() => {
        if (document.activeElement === searchInput) {
          window.sessionStorage.setItem(focusFlagKey, "1");
        }
        filterForm.requestSubmit();
      }, 250);
    };

    searchInput.addEventListener("input", submitWithDelay);
  };

  const initBulkDelete = () => {
    const bulkDeleteButton = document.getElementById("bulkDeleteBtn");
    const bulkDeleteForm = document.getElementById("bulkDeleteForm");
    const bulkDeleteIdsInput = document.getElementById("bulkDeleteIds");
    const bulkDeleteConfirmInput = document.getElementById("bulkDeleteConfirm");
    const selectAllCheckbox = document.getElementById("selectAllTickets");

    if (!bulkDeleteButton || !bulkDeleteForm || !bulkDeleteIdsInput || !bulkDeleteConfirmInput) return;

    const getTicketCheckboxes = () => Array.from(document.querySelectorAll(".ticketSelect"));

    const getSelectedTicketIds = () => {
      const uniqueIds = new Set(
        getTicketCheckboxes()
          .filter((checkbox) => checkbox.checked)
          .map((checkbox) => String(checkbox.value).trim())
          .filter(Boolean)
      );

      return Array.from(uniqueIds);
    };

    const updateSelectAllState = () => {
      if (!selectAllCheckbox) return;

      const ticketCheckboxes = getTicketCheckboxes();
      const selectedCount = ticketCheckboxes.filter((checkbox) => checkbox.checked).length;

      selectAllCheckbox.checked = ticketCheckboxes.length > 0 && selectedCount === ticketCheckboxes.length;
      selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < ticketCheckboxes.length;
    };

    const refreshUi = () => {
      const selectedCount = getSelectedTicketIds().length;
      const hasSelection = selectedCount > 0;

      bulkDeleteButton.disabled = !hasSelection;
      bulkDeleteButton.textContent = hasSelection
        ? `Bulk delete (${selectedCount})`
        : "Bulk delete";

      updateSelectAllState();
    };

    if (selectAllCheckbox) {
      selectAllCheckbox.addEventListener("change", () => {
        const shouldCheck = selectAllCheckbox.checked;
        getTicketCheckboxes().forEach((checkbox) => {
          checkbox.checked = shouldCheck;
        });
        refreshUi();
      });
    }

    let lastClickedCheckbox = null;

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("ticketSelect")) return;

      if (event.shiftKey && lastClickedCheckbox) {
        const checkboxes = getTicketCheckboxes();
        const start = checkboxes.indexOf(lastClickedCheckbox);
        const end = checkboxes.indexOf(target);

        if (start !== -1 && end !== -1) {
          const [from, to] = start < end ? [start, end] : [end, start];
          const shouldCheck = target.checked;

          checkboxes.slice(from, to + 1).forEach((checkbox) => {
            checkbox.checked = shouldCheck;
          });
        }
      }

      lastClickedCheckbox = target;
      refreshUi();
    });

    document.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("ticketSelect")) return;
      refreshUi();
    });

    bulkDeleteForm.addEventListener("submit", (event) => {
      const selectedTicketIds = getSelectedTicketIds();

      if (selectedTicketIds.length === 0) {
        event.preventDefault();
        refreshUi();
        return;
      }

      const typedConfirmation = window.prompt(
        `You are about to PERMANENTLY delete ${selectedTicketIds.length} ticket(s).\n\nType DELETE to confirm:`,
        ""
      );

      if ((typedConfirmation || "").trim().toUpperCase() !== "DELETE") {
        event.preventDefault();
        return;
      }

      bulkDeleteIdsInput.value = selectedTicketIds.join(",");
      bulkDeleteConfirmInput.value = "DELETE";

      bulkDeleteButton.disabled = true;
      bulkDeleteButton.textContent = "Deleting...";
    });

    refreshUi();
  };

  initLiveSearch();
  initBulkDelete();
})();
