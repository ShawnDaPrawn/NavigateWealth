import { useMemo, useState } from 'react';
import { Input } from '../ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { BrandInlineLoader, BrandSectionLoader } from '../ui/brand-loader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { useAuth } from '../auth/AuthContext';
import { usePortalDocuments, type DocumentItem } from '../portal/usePortalDocuments';
import {
  FileText,
  Download,
  ArrowUpRight,
  CreditCard,
  Search,
  ChevronRight,
  Files,
  ChevronDown,
} from 'lucide-react';

const EMPTY_DOCUMENTS: DocumentItem[] = [];

interface DocumentPack {
  id: string;
  title: string;
  documents: DocumentItem[];
  category: string;
  date: string;
}

// The shared endpoint returns the newest document first. Keep each pack at
// its most recent upload and sort its contents without mutating the query.
function groupDocuments(documents: DocumentItem[]): (DocumentItem | DocumentPack)[] {
  const packs = new Map<string, DocumentItem[]>();
  for (const doc of documents) {
    if (!doc.packId) continue;
    const pack = packs.get(doc.packId);
    if (pack) pack.push(doc);
    else packs.set(doc.packId, [doc]);
  }
  const groups: (DocumentItem | DocumentPack)[] = [];
  for (const doc of documents) {
    const pack = doc.packId && packs.get(doc.packId);
    if (!pack || pack.length < 2) {
      groups.push(doc);
    } else if (pack[0] === doc && doc.packId) {
      groups.push({
        id: doc.packId,
        title: doc.packTitle || doc.title.replace(/\s\(\d+\)$/, ''),
        documents: [...pack].sort((a, b) =>
          a.title.localeCompare(b.title, undefined, { numeric: true }),
        ),
        category: doc.productCategory,
        date: doc.uploadDate,
      });
    }
  }
  return groups;
}

export function TransactionsDocumentsPage() {
  const { user } = useAuth();
  return <DocumentVault key={user?.id} userId={user?.id ?? ''} />;
}

function DocumentVault({ userId }: { userId: string }) {
  const [activeTab, setActiveTab] = useState('documents');
  const { query, handleDownload } = usePortalDocuments(userId, activeTab === 'documents');
  const { data: documents = EMPTY_DOCUMENTS, isPending: loading, isError } = query;
  const [expandedPacks, setExpandedPacks] = useState<Set<string>>(new Set());
  const [selectedFilter, setSelectedFilter] = useState('all');

  const documentAction = (doc: DocumentItem) => (
    <Button
      variant="ghost"
      size="icon"
      className="size-13 text-primary"
      aria-label={`${doc.type === 'link' ? 'Open' : 'Download'} ${doc.title}`}
      onClick={() => handleDownload(doc)}
    >
      {doc.type === 'link' ? <ArrowUpRight /> : <Download />}
    </Button>
  );

  const togglePack = (packId: string) => {
    const newSet = new Set(expandedPacks);
    if (newSet.has(packId)) newSet.delete(packId);
    else newSet.add(packId);
    setExpandedPacks(newSet);
  };

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of documents) {
      const key = doc.productCategory || 'General';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const items: [string | null, number][] = [[null, documents.length]];
    return items.concat(Array.from(counts).sort(([a], [b]) => a.localeCompare(b)));
  }, [documents]);

  const term = search.trim().toLowerCase();
  const filtering = !!term || category !== null;
  const groupedDocuments = useMemo(() => {
    if (!filtering) return groupDocuments(documents);
    // Show the matching files directly, even inside a collapsed or mixed pack.
    return documents.filter(
      (doc) =>
        (!category || (doc.productCategory || 'General') === category) &&
        (!term ||
          [doc.title, doc.fileName, doc.packTitle, doc.productCategory].some((value) =>
            value?.toLowerCase().includes(term),
          )),
    );
  }, [category, documents, filtering, term]);

  // Formatting helpers
  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return '';
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const getCategoryColor = (category: string) => {
    switch (category) {
      case 'Life':
        return 'bg-red-50 text-red-700';
      case 'Short-Term':
        return 'bg-blue-50 text-blue-700';
      case 'Investment':
        return 'bg-green-50 text-green-700';
      case 'Medical Aid':
        return 'bg-purple-50 text-purple-700';
      case 'Retirement':
        return 'bg-orange-50 text-orange-700';
      case 'Estate':
        return 'bg-amber-50 text-amber-700';
      default:
        return 'bg-gray-50 text-gray-700';
    }
  };

  return (
    <div className="min-h-dvh bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-black">Transactions & Documents</h1>
          <p className="text-gray-600 mt-2">
            View your transaction history and access important documents
          </p>
        </div>

        <Tabs value={activeTab} className="space-y-6" onValueChange={setActiveTab}>
          <TabsList className="w-full h-15 bg-gray-100">
            <TabsTrigger
              value="transactions"
              className="data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <CreditCard className="h-4 w-4 mr-2" />
              Transactions
            </TabsTrigger>
            <TabsTrigger
              value="documents"
              className="data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <FileText className="h-4 w-4 mr-2" />
              Documents
            </TabsTrigger>
          </TabsList>

          {/* Transactions Tab */}
          <TabsContent value="transactions" className="space-y-6">
            {/* Filters */}
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <CardTitle className="text-black">Filter Transactions</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-4 [&>button]:min-h-13">
                  <Button
                    variant={selectedFilter === 'all' ? 'default' : 'outline'}
                    onClick={() => setSelectedFilter('all')}
                    className={
                      selectedFilter === 'all'
                        ? 'bg-purple-600 hover:bg-purple-700 text-white'
                        : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                    }
                  >
                    All Transactions
                  </Button>
                  <Button
                    variant={selectedFilter === 'deposits' ? 'default' : 'outline'}
                    onClick={() => setSelectedFilter('deposits')}
                    className={
                      selectedFilter === 'deposits'
                        ? 'bg-purple-600 hover:bg-purple-700 text-white'
                        : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                    }
                  >
                    Deposits
                  </Button>
                  <Button
                    variant={selectedFilter === 'withdrawals' ? 'default' : 'outline'}
                    onClick={() => setSelectedFilter('withdrawals')}
                    className={
                      selectedFilter === 'withdrawals'
                        ? 'bg-purple-600 hover:bg-purple-700 text-white'
                        : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                    }
                  >
                    Withdrawals
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Transactions List */}
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <CardTitle className="text-black">Recent Transactions</CardTitle>
                <CardDescription>Last 30 days of account activity</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {/* Transaction history is not connected to provider data yet. This list
                      used to show hard-coded example transactions to every client. */}
                  <div className="text-center py-10 text-sm text-gray-500">
                    <p className="font-medium text-gray-700 mb-1">No transactions to show yet</p>
                    <p>
                      Transaction history from your product providers will appear here. For a
                      statement now, see the Documents tab or contact us.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Documents Tab */}
          <TabsContent
            value="documents"
            className="grid grid-cols-1 gap-6 data-[state=inactive]:hidden"
          >
            {/* All Documents */}
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="text-black">All Documents</CardTitle>
                    <CardDescription aria-live="polite">
                      {loading ? (
                        <BrandInlineLoader label="Loading documents..." />
                      ) : isError ? null : (
                        `${filtering ? groupedDocuments.length + ' of ' : ''}${documents.length} ${documents.length === 1 ? 'document' : 'documents'}`
                      )}
                    </CardDescription>
                  </div>
                  {!loading && !isError && documents.length > 0 && (
                    <div className="relative w-full sm:max-w-sm">
                      <Search
                        className="absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        aria-label="Search documents"
                        placeholder="Search by name or pack"
                        className="h-13 pl-10"
                      />
                    </div>
                  )}
                </div>
                {!loading && !isError && (categories.length > 2 || category !== null) && (
                  <div
                    className="mt-3 flex flex-wrap gap-2"
                    role="group"
                    aria-label="Filter documents by category"
                  >
                    {categories.map(([name, count]) => (
                      <Button
                        key={name ?? '__all__'}
                        variant={category === name ? 'default' : 'outline'}
                        aria-pressed={category === name}
                        className="min-h-13 h-auto max-w-full whitespace-normal wrap-anywhere"
                        onClick={() => setCategory(name)}
                      >
                        {name || 'All'} ({count})
                      </Button>
                    ))}
                  </div>
                )}
              </CardHeader>
              <CardContent>
                {loading ? (
                  <BrandSectionLoader
                    title="Loading your documents"
                    message="Collecting statements, shared files, and document packs for this view."
                    containerClassName="py-4"
                  />
                ) : isError ? (
                  <div role="alert" className="space-y-3 text-center">
                    <p>We couldn’t load your documents.</p>
                    <Button
                      className="min-h-13"
                      disabled={query.isFetching}
                      onClick={() => query.refetch()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : groupedDocuments.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {filtering ? (
                      <>
                        <p>No matching documents</p>
                        <Button
                          className="mt-3 min-h-13"
                          variant="outline"
                          onClick={() => {
                            setSearch('');
                            setCategory(null);
                          }}
                        >
                          Clear filters
                        </Button>
                      </>
                    ) : (
                      'No documents found'
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedDocuments.map((item) => {
                      if ('documents' in item) {
                        // PACK RENDER
                        const isExpanded = expandedPacks.has(item.id);
                        return (
                          <div
                            key={item.id}
                            className="border border-gray-200 rounded-lg overflow-hidden"
                          >
                            <Button
                              variant="ghost"
                              aria-expanded={isExpanded}
                              className="w-full h-auto min-h-13 gap-3 p-3 sm:p-4 text-left whitespace-normal bg-gray-50/50 focus-visible:ring-inset"
                              onClick={() => togglePack(item.id)}
                            >
                              <span className="w-10 h-10 shrink-0 bg-blue-100 rounded-lg flex items-center justify-center">
                                <Files className="h-5 w-5 text-blue-600" />
                              </span>
                              <span className="flex-1 min-w-0 wrap-anywhere">
                                <span className="font-medium text-black">{item.title}</span>
                                <span className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                                  <Badge variant="secondary">{item.documents.length} files</Badge>
                                  <span>{formatDate(item.date)}</span>
                                  <Badge
                                    className={`${getCategoryColor(item.category)} max-w-full whitespace-normal border border-transparent`}
                                  >
                                    {item.category}
                                  </Badge>
                                </span>
                              </span>
                              <span>
                                {isExpanded ? (
                                  <ChevronDown className="h-5 w-5 text-gray-400" />
                                ) : (
                                  <ChevronRight className="h-5 w-5 text-gray-400" />
                                )}
                              </span>
                            </Button>
                            {isExpanded && (
                              <div className="bg-gray-50 border-t border-gray-200 p-2 sm:p-3 sm:pl-8 space-y-2">
                                {item.documents.map((doc) => (
                                  <div
                                    key={doc.id}
                                    className="flex items-center justify-between p-3 bg-white rounded border border-gray-200"
                                  >
                                    <div className="flex min-w-0 items-center gap-2 wrap-anywhere">
                                      <FileText className="h-4 w-4 shrink-0 text-gray-500" />
                                      <div>
                                        <p className="text-sm font-medium text-black">
                                          {doc.title}
                                        </p>
                                        <p className="text-xs text-gray-500">
                                          {[doc.fileName, formatFileSize(doc.fileSize)]
                                            .filter(Boolean)
                                            .join(' • ')}
                                        </p>
                                      </div>
                                    </div>
                                    {documentAction(doc)}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      } else {
                        // SINGLE DOC RENDER
                        const doc = item;
                        return (
                          <div
                            key={doc.id}
                            className="flex items-center justify-between p-4 border border-gray-200 rounded-lg hover:shadow-sm transition-shadow"
                          >
                            <div className="flex min-w-0 items-center gap-3 wrap-anywhere">
                              <div
                                className={`w-10 h-10 shrink-0 rounded-lg flex items-center justify-center ${doc.type === 'link' ? 'bg-purple-100' : 'bg-red-100'}`}
                              >
                                {doc.type === 'link' ? (
                                  <CreditCard className="h-5 w-5 text-purple-600" />
                                ) : (
                                  <FileText className="h-5 w-5 text-red-600" />
                                )}
                              </div>
                              <div>
                                <div className="font-medium text-black text-sm">{doc.title}</div>
                                {filtering && doc.packTitle && (
                                  <p className="text-xs text-muted-foreground">{doc.packTitle}</p>
                                )}
                                <div className="flex items-center flex-wrap gap-2 text-xs text-gray-600">
                                  <Badge
                                    className={`${getCategoryColor(doc.productCategory)} max-w-full whitespace-normal border border-transparent`}
                                  >
                                    {doc.productCategory}
                                  </Badge>
                                  {doc.type === 'document' && !!doc.fileSize && (
                                    <span>• {formatFileSize(doc.fileSize)}</span>
                                  )}
                                  <span>• {formatDate(doc.uploadDate)}</span>
                                </div>
                              </div>
                            </div>
                            {documentAction(doc)}
                          </div>
                        );
                      }
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export default TransactionsDocumentsPage;
