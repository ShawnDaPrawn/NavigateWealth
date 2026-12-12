import { useState, useMemo } from 'react';
import { usePortalDocuments, type DocumentItem } from '../portal/usePortalDocuments';
import { useAuth } from '../auth/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { BrandSectionLoader } from '../ui/brand-loader';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import {
  History,
  Search,
  Eye,
  Download,
  Star,
  FileText,
  Calendar,
  Heart,
  Shield,
  TrendingUp,
  Activity,
  Briefcase,
  Home,
  Link as LinkIcon,
  ExternalLink,
} from 'lucide-react';
import { PortalPageHeader } from '../portal/PortalPageHeader';

const EMPTY_DOCUMENTS: DocumentItem[] = [];
const categoryName = (item: DocumentItem) => item.productCategory?.trim() || 'General';
// Keep even a client category named "all" distinct from the filter reset.
const categoryValue = (name: string) => `category:${name}`;

export function HistoryPage() {
  const { user } = useAuth();
  // A search can contain a policy number, so reset filters as well as the list.
  return <DocumentHistory key={user?.id} userId={user?.id ?? ''} />;
}

function DocumentHistory({ userId }: { userId: string }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [dateRange, setDateRange] = useState<string>('all');
  const { query, handleDownload, updateDocument } = usePortalDocuments(userId, true);
  const { data: items = EMPTY_DOCUMENTS, isPending: isLoading, isError } = query;

  const categories = useMemo(
    () => Array.from(new Set(items.map(categoryName))).sort((a, b) => a.localeCompare(b)),
    [items],
  );

  // Filter items
  const filteredItems = useMemo(() => {
    let filtered = [...items];

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (item) =>
          item.title.toLowerCase().includes(query) ||
          (item.fileName && item.fileName.toLowerCase().includes(query)) ||
          (item.url && item.url.toLowerCase().includes(query)) ||
          (item.description && item.description.toLowerCase().includes(query)) ||
          item.policyNumber?.toLowerCase().includes(query),
      );
    }

    // Category filter
    if (selectedCategory !== 'all') {
      filtered = filtered.filter((item) => categoryValue(categoryName(item)) === selectedCategory);
    }

    // Date range filter
    if (dateRange !== 'all') {
      const now = new Date();
      const ranges: { [key: string]: number } = {
        week: 7,
        month: 30,
        '3months': 90,
        year: 365,
      };
      const days = ranges[dateRange];
      if (days) {
        const cutoffDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        filtered = filtered.filter((item) => new Date(item.uploadDate) >= cutoffDate);
      }
    }

    return filtered;
  }, [items, searchQuery, selectedCategory, dateRange]);

  const handleView = async (item: DocumentItem) => {
    if ((await handleDownload(item)) && item.status !== 'viewed') {
      await updateDocument(item.id, { status: 'viewed' });
    }
  };

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'Life':
        return <Heart className="h-4 w-4" />;
      case 'Short-Term':
        return <Shield className="h-4 w-4" />;
      case 'Investment Management':
      case 'Investment':
        return <TrendingUp className="h-4 w-4" />;
      case 'Medical Aid':
        return <Activity className="h-4 w-4" />;
      case 'Retirement Planning':
      case 'Retirement':
        return <Briefcase className="h-4 w-4" />;
      case 'Estate Planning':
      case 'Estate':
        return <Home className="h-4 w-4" />;
      default:
        return <FileText className="h-4 w-4" />;
    }
  };

  const getCategoryColor = (category: string) => {
    switch (category) {
      case 'Life':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'Short-Term':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Investment Management':
      case 'Investment':
        return 'bg-green-50 text-green-700 border-green-200';
      case 'Medical Aid':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'Retirement Planning':
      case 'Retirement':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      case 'Estate Planning':
      case 'Estate':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-gray-50 text-gray-700 border-gray-200';
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  // Stats
  const totalItems = items.length;
  const totalDocs = items.filter((i) => i.type === 'document').length;
  const totalLinks = items.filter((i) => i.type === 'link').length;
  const newItems = items.filter((i) => i.status === 'new').length;
  const favouriteItems = items.filter((i) => i.isFavourite).length;

  return (
    <div className="min-h-screen bg-[#f8f9fb]">
      <PortalPageHeader
        title="Document History"
        subtitle="Access all your policy documents and links"
        icon={History}
        compact
      />
      <div className="mx-auto max-w-screen-2xl px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Stats Sidebar */}
          <div
            className="order-last lg:order-first lg:col-span-1 space-y-6"
            hidden={isLoading || isError}
          >
            <Card className="border-gray-200 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Quick Stats</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Total Items</span>
                  <span className="text-gray-900">{totalItems}</span>
                </div>
                <div className="h-px bg-gray-200" />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Documents</span>
                  <span className="text-gray-900">{totalDocs}</span>
                </div>
                <div className="h-px bg-gray-200" />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Links</span>
                  <span className="text-gray-900">{totalLinks}</span>
                </div>
                <div className="h-px bg-gray-200" />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">New</span>
                  <Badge className="bg-blue-100 text-blue-800">{newItems}</Badge>
                </div>
                <div className="h-px bg-gray-200" />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Favourites</span>
                  <span className="text-gray-900">{favouriteItems}</span>
                </div>
              </CardContent>
            </Card>

            {/* Category Legend */}
            {categories.length > 0 && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader>
                  <CardTitle className="text-base">Categories</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {categories.map((category) => (
                    <div
                      key={category}
                      className="flex items-center gap-2 text-sm text-gray-600 wrap-anywhere"
                    >
                      <span className={`rounded p-1 ${getCategoryColor(category)}`}>
                        {getCategoryIcon(category)}
                      </span>
                      <span>{category}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Main Content */}
          <div className="lg:col-span-3 space-y-6">
            {/* Search and Filters */}
            <Card className="border-gray-200 shadow-sm">
              <CardContent className="p-6">
                <div className="space-y-4">
                  {/* Search Bar */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <Input
                      placeholder="Search documents..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      aria-label="Search documents"
                      className="pl-10 pr-4 h-13"
                    />
                  </div>

                  {/* Filter Row */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Category Filter */}
                    <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                      <SelectTrigger
                        aria-label="Category"
                        className="min-h-13 data-[size=default]:h-auto whitespace-normal text-left wrap-anywhere [&>[data-slot=select-value]]:line-clamp-none"
                      >
                        <SelectValue placeholder="All Categories" />
                      </SelectTrigger>
                      <SelectContent className="w-[var(--radix-select-trigger-width)] [&_[role=option]]:min-h-13 wrap-anywhere">
                        <SelectItem value="all">All Categories</SelectItem>
                        {categories.map((category) => (
                          <SelectItem key={category} value={categoryValue(category)}>
                            {category}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Date Range Filter */}
                    <Select value={dateRange} onValueChange={setDateRange}>
                      <SelectTrigger aria-label="Date range" className="min-h-13">
                        <SelectValue placeholder="All Time" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Time</SelectItem>
                        <SelectItem value="week">Last 7 Days</SelectItem>
                        <SelectItem value="month">Last 30 Days</SelectItem>
                        <SelectItem value="3months">Last 3 Months</SelectItem>
                        <SelectItem value="year">Last Year</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Results Count */}
            <div hidden={isLoading || isError} className="flex items-center justify-between">
              <p className="text-sm text-gray-600">
                Showing {filteredItems.length} of {items.length} items
              </p>
              {(searchQuery || selectedCategory !== 'all' || dateRange !== 'all') && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setDateRange('all');
                  }}
                  className="min-h-13 text-primary"
                >
                  Clear Filters
                </Button>
              )}
            </div>

            {/* Item List */}
            <div className="space-y-3">
              {isLoading ? (
                <Card className="border-gray-200 shadow-sm">
                  <CardContent className="p-6">
                    <BrandSectionLoader
                      title="Loading your documents"
                      message="Organising files, statements, and recent activity for this view."
                      containerClassName="py-4"
                    />
                  </CardContent>
                </Card>
              ) : isError ? (
                <div role="alert" className="space-y-3 text-center">
                  <p>We couldn’t load your document history.</p>
                  <Button
                    className="min-h-13"
                    disabled={query.isFetching}
                    onClick={() => query.refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : filteredItems.length === 0 ? (
                <Card className="border-gray-200 shadow-sm">
                  <CardContent className="p-12 text-center">
                    <FileText className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                    <p className="text-gray-600">
                      {items.length === 0 ? 'No documents yet' : 'No items found'}
                    </p>
                    <p className="text-sm text-gray-500 mt-1">
                      {items.length === 0
                        ? 'Your advisor will upload documents and links for you here'
                        : 'Try adjusting your search or filters'}
                    </p>
                  </CardContent>
                </Card>
              ) : (
                filteredItems.map((item) => (
                  <Card
                    key={item.id}
                    className="border-gray-200 shadow-sm hover:shadow-md transition-shadow"
                  >
                    <CardContent className="p-6">
                      <div className="flex items-start gap-4">
                        {/* Icon */}
                        <div className="hidden sm:block flex-shrink-0">
                          <div
                            className={`h-12 w-12 rounded-lg flex items-center justify-center ${
                              item.type === 'link' ? 'bg-purple-50' : 'bg-red-50'
                            }`}
                          >
                            {item.type === 'link' ? (
                              <LinkIcon className="h-6 w-6 text-purple-600" />
                            ) : (
                              <FileText className="h-6 w-6 text-red-600" />
                            )}
                          </div>
                        </div>

                        {/* Item Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 wrap-anywhere">
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <h3 className="text-gray-900">{item.title}</h3>
                                {item.status === 'new' && (
                                  <Badge className="bg-blue-100 text-blue-800 text-xs">New</Badge>
                                )}
                                <Badge
                                  variant="outline"
                                  className={`text-xs ${
                                    item.type === 'link'
                                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                                      : 'bg-gray-50 text-gray-700 border-gray-200'
                                  }`}
                                >
                                  {item.type === 'link' ? 'Link' : 'Document'}
                                </Badge>
                              </div>

                              {item.type === 'document' && item.fileName && (
                                <p className="text-sm text-gray-600 mb-2">{item.fileName}</p>
                              )}

                              {item.type === 'link' && item.url && (
                                <p className="text-sm text-purple-600 mb-2 truncate">{item.url}</p>
                              )}

                              {item.type === 'link' && item.description && (
                                <p className="text-sm text-gray-600 mb-2">{item.description}</p>
                              )}

                              <div className="flex flex-wrap items-center gap-3 text-sm text-gray-500">
                                <div className="flex items-center gap-1.5">
                                  <Calendar className="h-4 w-4" />
                                  {formatDate(new Date(item.uploadDate))}
                                </div>
                                {item.type === 'document' && !!item.fileSize && (
                                  <div className="contents">
                                    <span>•</span>
                                    <span>{(item.fileSize / 1024 / 1024).toFixed(2)} MB</span>
                                  </div>
                                )}
                                {item.policyNumber && (
                                  <div className="contents">
                                    <span>•</span>
                                    <span className="text-gray-600">{item.policyNumber}</span>
                                  </div>
                                )}
                              </div>

                              <div className="mt-3">
                                <Badge
                                  variant="outline"
                                  className={`${getCategoryColor(categoryName(item))} max-w-full whitespace-normal gap-1.5`}
                                >
                                  {getCategoryIcon(categoryName(item))}
                                  {categoryName(item)}
                                </Badge>
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex flex-wrap items-center gap-2 flex-shrink-0 [&>button]:min-h-13">
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Favourite ${item.title}`}
                                aria-pressed={!!item.isFavourite}
                                onClick={() =>
                                  updateDocument(item.id, { isFavourite: !item.isFavourite })
                                }
                                className={
                                  item.isFavourite
                                    ? 'min-w-13 text-yellow-600'
                                    : 'min-w-13 text-gray-600'
                                }
                              >
                                <Star
                                  className={`h-5 w-5 ${item.isFavourite ? 'fill-current' : ''}`}
                                />
                              </Button>
                              {item.type === 'document' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleView(item)}
                                  className="gap-2"
                                >
                                  <Download className="h-4 w-4" />
                                  Download
                                </Button>
                              )}
                              <Button
                                size="sm"
                                onClick={() => handleView(item)}
                                className="bg-[#6d28d9] hover:bg-[#5b21b6] gap-2"
                              >
                                {item.type === 'link' ? (
                                  <div className="contents">
                                    <ExternalLink className="h-4 w-4" />
                                    Open
                                  </div>
                                ) : (
                                  <div className="contents">
                                    <Eye className="h-4 w-4" />
                                    View
                                  </div>
                                )}
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default HistoryPage;
