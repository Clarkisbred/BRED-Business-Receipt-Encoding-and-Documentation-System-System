package com.bred.rms.repositories;

import com.bred.rms.services.ReceiptQuery;

/** Optional server-side paging capability for receipt repositories. */
public interface ReceiptPageRepository {
    ReceiptPage findPage(ReceiptQuery query, int offset, int limit);
}
